import { expect, it } from 'vitest'
import { settings } from '../core/config.ts'
import { createState } from '../core/engine.ts'
import { ground } from '../core/geometry.ts'
import { getMap, mapIds, type ArenaMap } from '../core/maps.ts'
import type { Vec } from '../core/types.ts'
import { createIsland } from '../scenery/island.mjs'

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
        for (const part of [node.geometry, node.material]) {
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
