import { expect, it } from 'vitest'
import { settings } from '../core/config.ts'
import { createState } from '../core/engine.ts'
import { ground } from '../core/geometry.ts'
import { getMap, mapIds, type ArenaMap } from '../core/maps.ts'
import type { Vec } from '../core/types.ts'
import { createIsland } from '../scenery/island.mjs'
import { battleFit, coverPoints, droppedBlade } from '../ui/projection.ts'

type Node = ReturnType<typeof createIsland>['root']
const first = settings.stages[0]

function mesh(root: Node, name: string) {
  const node = root.getObjectByName(name)
  if (!node?.isMesh) throw Error('找不到 ' + name)
  return node
}

function area(map: ArenaMap, b: Vec) {
  let total = 4 * b.x * b.y
  for (const hole of map.holes) {
    const w = Math.min(b.x, hole.right) - Math.max(-b.x, hole.left)
    const h = Math.min(b.y, hole.bottom) - Math.max(-b.y, hole.top)
    total -= Math.max(0, w) * Math.max(0, h)
  }
  return total
}

// 實際送進 WebGL 的三角形投影，不借用場景的切割程式重算答案。另檢查每個面靠近三頂點的樣本。
function checkSurface(root: Node, map: ArenaMap, size: Vec, safe?: Vec) {
  const node = mesh(root, safe ? 'warning' : 'deck')
  const v = node.geometry.getAttribute('position').array
  if (!safe) {
    const uv = node.geometry.getAttribute('uv').array
    for (let i = 0; i < v.length / 3; i++) {
      expect(uv[i * 2]).toBeCloseTo(.5 + v[i * 3]! / (2 * first.x), 6)
      expect(uv[i * 2 + 1]).toBeCloseTo(.5 - v[i * 3 + 2]! / (2 * first.y), 6)
    }
  }
  let total = 0
  for (let k = 0; k < v.length; k += 9) {
    const x = v[k]!, h = v[k + 1]!, y = v[k + 2]!
    const b = v[k + 3]!, c = v[k + 5]!, d = v[k + 6]!, e = v[k + 8]!
    if (h < .017) total += ((c - y) * (d - x) - (e - y) * (b - x)) / 2
    for (const [a, z] of [[x, y], [b, c], [d, e]] as const) {
      const pos = { x: a * .91 + .03 * (x + b + d), y: z * .91 + .03 * (y + c + e) }
      if (!ground(pos, size, map.id) || (safe && ground(pos, safe, map.id))) {
        throw Error(map.name + (safe ? ' 的預警超出即將崩落區 ' : ' 的地表超出可見陸地 ') + JSON.stringify(pos))
      }
    }
  }
  expect(total).toBeCloseTo(area(map, size) - (safe ? area(map, safe) : 0), 4)
}

for (const id of mapIds) {
  const map = getMap(id)
  it(map.name + '的五段實際地表與四次預警，都按坑和即將崩落的邊界裁切', () => {
    const island = createIsland(map)
    const resources = new Map<object, number>()
    for (const [i, size] of settings.stages.entries()) {
      const next = settings.stages[i + 1]
      island.update(size, next, [], i * 10, false)
      checkSurface(island.root, map, size)
      if (next) checkSurface(island.root, map, size, next)
      else expect(island.root.getObjectByName('warning')).toBeUndefined()
      if (i > 0) expect(island.root.getObjectByName('chips')).toBeDefined()
      island.root.traverse(node => {
        if (!node.isMesh) return
        const parts = [node.geometry, node.material, ...(node.isInstancedMesh ? [node] : [])]
        for (const part of parts) {
          if (resources.has(part)) continue
          resources.set(part, 0)
          part.addEventListener('dispose', () => resources.set(part, resources.get(part)! + 1))
        }
      })
      island.update(size, next, [], i * 10 + 1, true)
      expect(island.root.getObjectByName('chips')).toBeUndefined()
    }
    island.dispose()
    island.dispose()
    expect(new Set(resources.values())).toEqual(new Set([1]))
  })

  it(map.name + '的塔身和轉動葉片不超越柱基，兩種鏡頭都只淡化遮住人物的部分', () => {
    for (const detail of ['high', 'low'] as const) {
      const island = createIsland(map, detail)
      const towers = island.root.children.filter(n => n.name === 'cover')
      expect(towers).toHaveLength(map.pillars.length)
      const players = createState(61, 'duel', 'C150', id).players.map(p => p.pos)
      for (const [portrait, pitch] of [[false, .74], [true, .74], [true, .84]] as const) {
        island.update(first, undefined, players, 0, portrait, pitch)
        for (const [index, tower] of towers.entries()) {
          const p = map.pillars[index]!
          expect({ x: tower.position.x, y: tower.position.z }).toEqual(p)
          let max = 0
          for (const node of tower.children) {
            if (!node.isMesh) throw Error('柱體缺少網格')
            expect(node.material.opacity).toBe(1)
            const v = node.geometry.getAttribute('position').array
            for (let k = 0; k < v.length; k += 3) {
              const x = node.name === 'rotor' ? Math.hypot(v[k]!, v[k + 1]!) : v[k]!
              max = Math.max(max, Math.hypot(x, v[k + 2]! + node.position.z))
            }
          }
          expect(max).toBeLessThanOrEqual(settings.pillar + .00001)
        }
        const p = map.pillars[0]!
        const rear = { x: p.x + (portrait ? 1.33 : 0), y: p.y - (portrait ? 0 : 1.33) }
        island.update(first, undefined, [rear], .25, portrait, pitch)
        expect(mesh(towers[0]!, 'pillar').material.opacity).toBeLessThan(.5)
        expect(mesh(island.root, 'bases').material.opacity).toBe(1)
        island.update(first, undefined, [], .5, portrait, pitch)
        expect(mesh(towers[0]!, 'pillar').material.opacity).toBe(1)
      }
      island.dispose()
    }
  })
}

it('減少動態時保留定色預警與新邊界，關閉飄落碎塊', () => {
  const island = createIsland(getMap('harbor-1'))
  const next = settings.stages[1]
  for (const time of [0, .14, 1.8]) {
    island.update(first, next, [], time, false, .74, false)
    expect(mesh(island.root, 'warning').material.opacity).toBe(.59)
  }
  island.update(next, undefined, [], 2, false, .74, false)
  expect(island.root.getObjectByName('chips')).toBeUndefined()
  expect(island.root.getObjectByName('warning')).toBeUndefined()
  checkSurface(island.root, getMap('harbor-1'), next)
  island.dispose()
})

it('同島預警共用材質，跳階與回放不留下過期的預警或碎塊，關閉時才釋放', () => {
  const map = getMap('kiln-1')
  const island = createIsland(map)
  const other = createIsland(map)
  const later = settings.stages[3]
  island.update(first, settings.stages[1], [], 1, false)
  const flash = mesh(island.root, 'warning').material
  let count = 0
  flash.addEventListener('dispose', () => { count++ })
  island.update(later, undefined, [], 40, true)
  other.update(later, undefined, [], 40, true)
  expect(island.root.getObjectByName('warning')).toBeUndefined()
  expect(island.root.getObjectByName('chips')).toBeUndefined()
  const vertices = (root: Node) => mesh(root, 'deck').geometry.getAttribute('position').array
  expect(vertices(island.root)).toEqual(vertices(other.root))
  island.update(later, settings.stages[4], [], 41, false)
  other.update(later, settings.stages[4], [], 42, true)
  expect(mesh(island.root, 'warning').material).toBe(flash)
  expect(mesh(other.root, 'warning').material).not.toBe(flash)
  expect(mesh(other.root, 'warning').material.opacity).not.toBe(flash.opacity)
  island.update(settings.stages[4], undefined, [], 42, true)
  expect(island.root.getObjectByName('chips')).toBeDefined()
  island.update(first, undefined, [], 42.01, false)
  expect(island.root.getObjectByName('chips')).toBeUndefined()
  checkSurface(island.root, map, first)
  expect(count).toBe(0)
  other.dispose()
  island.dispose()
  island.dispose()
  expect(count).toBe(1)
})

it('橫直切換時帆船和各雲團維持寬面朝向鏡頭，雲團中心不換位', () => {
  const island = createIsland(getMap('harbor-1'))
  const clouds = mesh(island.root, 'clouds')
  const boats = mesh(island.root, 'racers')
  expect(clouds.isInstancedMesh).toBe(true)
  let anchors: number[] | undefined
  for (const portrait of [false, true, false]) {
    const area = portrait ? { x: 7, y: 95, width: 346, height: 468.2 } : { x: 0, y: 0, width: 1280, height: 720 }
    const camera = battleFit(area, portrait, portrait)
    island.update(first, undefined, [], 1, portrait, portrait ? .84 : .74, false, camera)
    expect(boats.rotation.y).toBe(portrait ? -Math.PI / 2 : 0)
    expect(boats.visible).toBe(true)
    const matrices = clouds.instanceMatrix!.array, points = []
    for (let i = 0; i < matrices.length; i += 16) {
      const visible = matrices[i + (portrait ? 2 : 0)]!
      const foreshortened = Math.abs(matrices[i + (portrait ? 0 : 2)]!)
      expect(visible).toBeGreaterThan(foreshortened * 8)
      points.push(matrices[i + 12]!, matrices[i + 14]!)
    }
    if (anchors) expect(points).toEqual(anchors)
    anchors = points
  }
  island.dispose()
})

it('地面先縮好，碎塊在下方分別旋轉、加速、消退，省資源不配置碎塊', () => {
  const map = getMap('harbor-1')
  const next = settings.stages[1]
  const island = createIsland(map)
  island.update(first, next, [], 0, false)
  island.update(next, undefined, [], 1, false)
  checkSurface(island.root, map, next)
  const chips = mesh(island.root, 'chips')
  expect(chips.isInstancedMesh).toBe(true)
  const data = chips.instanceMatrix!.array, initialCount = chips.count!
  expect(initialCount).toBeGreaterThan(2)
  const start = data.slice()
  for (let i = 13; i < start.length; i += 16) expect(start[i]).toBeLessThan(0)
  island.update(next, undefined, [], 1.1, false)
  const halfway = data.slice()
  expect(halfway[0]).not.toEqual(start[0])
  expect(halfway[13]! - start[13]!).not.toEqual(halfway[29]! - start[29]!)
  island.update(next, undefined, [], 1.2, false)
  expect(halfway[13]! - data[13]!).toBeGreaterThan(start[13]! - halfway[13]!)
  island.update(next, undefined, [], 1.56, false)
  expect(chips.count).toBeLessThan(initialCount)
  island.update(next, undefined, [], 1.7, false)
  expect(island.root.getObjectByName('chips')).toBeUndefined()
  island.dispose()

  const low = createIsland(map, 'low')
  low.update(first, next, [], 0, false)
  low.update(next, undefined, [], 1, false)
  expect(low.root.getObjectByName('chips')).toBeUndefined()
  low.dispose()
})

it('造型頂點保持 32 位元位置，縮小後的面法線仍與實際三角形垂直且同向', () => {
  for (const id of mapIds) {
    const island = createIsland(getMap(id))
    island.update(first, settings.stages[1], [], 0, false)
    let total = 0, error = 0
    island.root.traverse(node => {
      if (!node.isMesh || node.name === 'deck') return
      const v = node.geometry.getAttribute('position').array
      const color = node.geometry.getAttribute('color')
      const normal = node.geometry.getAttribute('normal')
      expect(v).toBeInstanceOf(Float32Array)
      expect(color.normalized && normal.normalized).toBe(true)
      expect(color.array.byteLength + normal.array.byteLength).toBe(v.byteLength)
      for (let k = 0; k < v.length; k += 9) {
        const x = v[k + 3]! - v[k]!, y = v[k + 4]! - v[k + 1]!, z = v[k + 5]! - v[k + 2]!
        const a = v[k + 6]! - v[k]!, b = v[k + 7]! - v[k + 1]!, c = v[k + 8]! - v[k + 2]!
        const n = [y * c - z * b, z * a - x * c, x * b - y * a]
        const length = Math.hypot(...n)
        if (!length) throw Error(id + ' 的 ' + node.name + ' 含零面積三角形')
        for (let j = 0; j < 9; j++) {
          error = Math.max(error, Math.abs(n[j % 3]! / length - normal.array[k + j]! / 32767))
        }
        total++
      }
    })
    expect(total).toBeGreaterThan(0)
    expect(error).toBeLessThan(.001)
    island.dispose()
  }
})

it('柱體淡化取實際鏢心，彈回過程、地面、飛行與回手分開處理',()=>{
  const map=getMap('harbor-1')
  for (const portrait of [false,true]) {
    const axes=battleFit({ x:0,y:0,width:portrait?360:1280,height:portrait?740:720 },portrait,portrait)
    const island=createIsland(map)
    const pillar=mesh(island.root,'pillar')
    const players=createState(31,'duel','C150',map.id).players
    const blade=players[0].blade
    blade.pos=portrait?{x:-2.37,y:0}:{x:-3.45,y:-1.08}
    for (const phase of ['held','out','hover','back','down','held'] as const) {
      blade.phase=phase
      const centers=coverPoints(axes,players,57,{})
      expect(centers).toHaveLength(phase==='held'?2:3)
      island.update(first,undefined,centers,1,portrait,portrait?.84:.74)
      expect(pillar.material.opacity).toBeCloseTo(phase==='held'?1:.18,6)
    }
    blade.phase='down'
    const bounce={tick:50,path:[blade.pos,{x:0,y:-1}]}
    blade.pos=bounce.path[1]!
    for (const t of [50,53,56,59,62]) {
      const centers=coverPoints(axes,players,t,{A:bounce})
      expect(centers[1]).toEqual(droppedBlade(axes,blade.pos,t,bounce).center)
    }
    island.dispose()
  }
})

it('重建塌陷碎塊時跳刻、倒帶、重連與順播一致，跳過後不補播',()=>{
  for (const id of mapIds) {
    const map=getMap(id)
    const island=createIsland(map)
    for(let i=1;i<settings.stages.length;i++) {
      const previous=settings.stages[i-1]!, size=settings.stages[i]!
      const draw=(t:number,motion=true)=>{
        island.update(size,undefined,[],109.83,false,.74,motion,undefined,{previous,seconds:t/60})
        const node=island.root.getObjectByName('chips')
        if(!node?.isMesh) return
        return node.instanceMatrix!.array.slice(0,node.count!*16)
      }
      island.update(previous,size,[],8,false)
      const now=draw(5)
      expect(now?.length).toBeGreaterThan(16)
      expect(draw(100)).toBeUndefined()
      expect(draw(5)).toEqual(now)
      expect(draw(5,false)).toBeUndefined()
      expect(draw(5)).toEqual(now)
      island.update(previous,size,[],8,false)
      expect(draw(100)).toBeUndefined()
      island.update(first,undefined,[],0,false)
      expect(draw(5)).toEqual(now)
    }
    island.dispose()
    const low=createIsland(map,'low')
    low.update(settings.stages[1],undefined,[],0,false,.74,true,undefined,{previous:first,seconds:.11})
    expect(low.root.getObjectByName('chips')).toBeUndefined()
    low.dispose()
  }
})
