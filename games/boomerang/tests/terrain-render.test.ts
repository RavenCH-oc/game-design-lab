import { expect, it } from 'vitest'
import { bounds, dist, ground, warning } from '../core/geometry.ts'
import { createTerrain } from '../core/engine.ts'
import { distanceToAxis } from '../core/capsule.ts'
import { getTerrain } from '../core/maps.ts'
import { outline, terrainIds, type Stage, type Terrain } from '../core/terrain.ts'
import type { Vec } from '../core/types.ts'
import { createTerrainScene } from '../scenery/terrain.mjs'
import { capsule, surface } from '../scenery/terrain-shape.ts'
import { heights, pitch, planePoint } from '../ui/plane.ts'
import { battleFit, coverPoints, screenPoint, terrainFit, worldPoint } from '../ui/projection.ts'
import { projected } from './projection3d.mjs'

type Node = ReturnType<typeof createTerrainScene>['root']
function mesh(root: Node, name: string) {
  const part = root.getObjectByName(name)
  if (!part?.isMesh) throw Error('缺少白模網格 '+name)
  return part
}

// 獨立面積驗算。各矩形坑按象限切開，再積分裁掉 |x|+|y| 超出切角的部分。
function area(map: Terrain, size: Stage) {
  const {x,y,cut=0} = size
  let sum = 4*x*y-2*cut*cut
  const corner = (u: number,v: number) => Math.max(0,x+y-cut-u-v)**2/2
  for (const h of map.holes) for (const sx of [-1,1]) for (const sy of [-1,1]) {
    const a = Math.max(0,sx<0 ? -h.right : h.left), b = Math.min(x,sx<0 ? -h.left : h.right)
    const c = Math.max(0,sy<0 ? -h.bottom : h.top), d = Math.min(y,sy<0 ? -h.top : h.bottom)
    if (b>a && d>c) sum -= corner(a,c)-corner(b,c)-corner(a,d)+corner(b,d)
  }
  return sum
}

function measure(root: Node, map: Terrain, size: Stage, safe?: Stage) {
  const points = mesh(root,safe?'warning':'deck').geometry.getAttribute('position').array
  let total = 0
  for (let i=0;i<points.length;i+=9) {
    const h=points[i+1]!
    // 側壁有一條邊貼地，三頂點全在地面以上才是地表或標記。
    if (h<0 || points[i+4]!<0 || points[i+7]!<0) continue
    const x=points[i]!, y=points[i+2]!, u=points[i+3]!, v=points[i+5]!, s=points[i+6]!, t=points[i+8]!
    const ar = ((v-y)*(s-x)-(t-y)*(u-x))/2
    if (ar<=0) throw Error('地表出現退化或向下的三角形')
    if (safe || h===0) total += ar
    for (const [a,b] of [[x,y],[u,v],[s,t]] as const) {
      const p = {x:.91*a+.03*(x+u+s),y:.91*b+.03*(y+v+t)}
      if (!ground(p,size,map.id) || safe && ground(p,safe,map.id)) {
        throw Error('地表或預警超出物理範圍 '+JSON.stringify({id:map.id,size,p}))
      }
    }
  }
  expect(total).toBeCloseTo(area(map,size)-(safe ? area(map,safe) : 0),4)
}

for (const id of terrainIds) {
  const map = getTerrain(id)
  it(map.name+'兩種畫質逐段核對三角面與預警，換圖釋放每份資源一次',()=>{
    for (const detail of ['high','low'] as const) {
      const scene = createTerrainScene(map,detail)
      const tracked = new Map<object,number>()
      const order = [...map.stages,map.stages[1]!,map.stages[4]!,map.stages[0]!]
      for (const size of order) {
        const next = map.stages[map.stages.indexOf(size)+1]
        for (const t of next ? [size.tick,next.tick-121,next.tick-120,next.tick-1] : [size.tick]) {
          const safe = warning(t,id)
          expect(safe).toEqual(next && t>=next.tick-120 ? next : undefined)
          scene.update(bounds(t,id),safe,[],t/60,false,.74,false)
          if (safe) {
            measure(scene.root,map,size,safe)
            expect(mesh(scene.root,'warning').material.opacity).toBe(.79)
          } else expect(scene.root.getObjectByName('warning')).toBeUndefined()
          scene.root.traverse(node=>{
            if (!node.isMesh) return
            for (const item of [node.geometry,node.material]) if (!tracked.has(item)) {
              tracked.set(item,0)
              item.addEventListener('dispose',()=>tracked.set(item,tracked.get(item)!+1))
            }
          })
        }
        measure(scene.root,map,size)
        for (const {a,b} of surface(size,map.holes).shore) {
          const mid = {x:(a.x+b.x)/2,y:(a.y+b.y)/2}, k=.0001/dist(a,b)
          const side = (v:number) => ({x:mid.x+(a.y-b.y)*v,y:mid.y+(b.x-a.x)*v})
          expect(ground(side(k),size,id)).toBe(true)
          expect(ground(side(-k),size,id)).toBe(false)
        }
      }
      scene.dispose()
      scene.dispose()
      expect(new Set(tracked.values())).toEqual(new Set([1]))
    }
  })

  it(map.name+'實體牆和圓柱於直橫式遮擋才淡化，塌陷後輪廓仍在原處',()=>{
    for (const quality of ['high','low'] as const) {
      const scene = createTerrainScene(map,quality)
      const bodies = scene.root.children.filter(n=>n.name==='cover')
      expect(bodies.length).toBe(map.walls.length)
      const base = mesh(scene.root,'bases').geometry.getAttribute('position').array
      const marked = new Set<number>()
      for (let i=0;i<base.length;i+=3) {
        const p = {x:base[i]!,y:base[i+2]!}
        const index = map.walls.findIndex(w=>distanceToAxis(p,w)<=w.r+1e-6)
        if (index<0) throw Error('牆基超出碰撞區域')
        const wall = map.walls[index]!
        if (Math.abs(distanceToAxis(p,wall)-wall.r)<1e-6) marked.add(index)
      }
      expect(marked.size).toBe(map.walls.length)
      for (const [i,{a,b,r}] of map.walls.entries()) {
        const body = mesh(bodies[i]!,'cover')
        const xyz = body.geometry.getAttribute('position').array
        const dx=b.x-a.x, dy=b.y-a.y
        let largest = 0
        for (let j=0;j<xyz.length;j+=3) {
          const x=xyz[j]!-a.x, y=xyz[j+2]!-a.y
          const t=Math.max(0,Math.min(1,(x*dx+y*dy)/(dx*dx+dy*dy || 1)))
          largest = Math.max(largest,Math.hypot(x-t*dx,y-t*dy))
        }
        expect(largest).toBeCloseTo(r-.032,5)
        for (const portrait of [true,false]) {
          const axis = (p:Vec) => portrait ? p.x : -p.y
          const offset = (p:Vec,d:number) => portrait ? {x:p.x+d,y:p.y} : {x:p.x,y:p.y-d}
          const far = axis(a)>axis(b) ? a : b, near = far===a ? b : a
          const last = map.stages.at(-1)!
          scene.update(last,undefined,[offset(far,r+.36)],0,portrait,portrait ? .84 : .74)
          expect(body.material.opacity).toBeLessThan(.5)
          expect(mesh(scene.root,'bases').material.opacity).toBe(1)
          scene.update(last,undefined,[offset(near,-r-.36)],0,portrait,portrait ? .84 : .74)
          expect(body.material.opacity).toBe(1)
          expect(scene.root.children).toContain(body)
          expect(body.visible).toBe(true)
        }
      }
      scene.dispose()
    }
  })
}

it('回看量測使用所選分刻的 3D 鏢心判斷遮擋，切回當刻即復原',()=>{
  const map = getTerrain('castle-1'), wall = map.walls[0]!, scene = createTerrainScene(map)
  const players = createTerrain(42,map.id,2).players
  const p=players[0]
  p.blade = {...p.blade,phase:'out',pos:{x:0,y:0}}
  const face = mesh(scene.root,'cover')
  for (const portrait of [true,false]) {
    const cam = battleFit({x:0,y:0,width:portrait?360:1280,height:portrait?740:720},portrait,portrait,map.id)
    const blade = portrait ? {...wall.b,x:wall.b.x+wall.r+.15} : {...wall.a,y:wall.a.y-wall.r-.15}
    for (const reading of [{owner:p.id,blade},undefined]) {
      const targets = coverPoints(cam,players,50,{},heights.P2,reading)
      scene.update(map.stages[0]!,undefined,targets,0,portrait,pitch(cam))
      expect(face.material.opacity).toBeCloseTo(reading?.blade ? .18 : 1)
    }
  }
  scene.dispose()
})

it('桌機與兩種手機畫幅的 P0、P2 使用同一取景和反解，縮圈不切掉擋鏢位置',()=>{
  for (const [w,h,x,y,right,bottom,touch] of [
    [360,740,7,95,7,174,true],[360,740,7,117,7,174,true],
    [800,360,119,6,223,8,true],[1280,720,24,82,24,82,false],
  ] as const) {
    const area={x,y,width:w-x-right,height:h-y-bottom}
    for (const id of terrainIds) {
      const map = getTerrain(id), axes=battleFit(area,touch,h>w,id), project=projected(axes,w,h)
      expect(axes).toEqual(terrainFit(area,touch,h>w,map.stages[0]!))
      const points = [...map.stages.flatMap(outline),...map.walls.flatMap(w=>capsule(w)),map.duel,map.royale]
      const planes = map.seats.includes(2) ? [heights.P0,heights.P2] : [heights.P0]
      for (const p of points) for (const lift of planes) {
        const pixel = project(p,0,lift)
        expect(dist(screenPoint(axes,planePoint(p,axes,lift)),pixel)).toBeLessThan(1e-8)
        expect(dist(planePoint(worldPoint(axes,pixel),axes,-lift),p)).toBeLessThan(1e-8)
        expect(pixel.x).toBeGreaterThan(x)
        expect(pixel.x).toBeLessThan(w-right)
        expect(pixel.y).toBeGreaterThan(y)
        expect(pixel.y).toBeLessThan(h-bottom)
      }
      expect(pitch(axes)).toBeGreaterThanOrEqual(.70)
    }
    for (const {x:half,y:cross} of [{x:7.5,y:5},{x:13.5,y:9}]) {
      const camera = terrainFit(area,touch,h>w,{x:half,y:cross})
      const low = screenPoint(camera,{x:-half,y:cross}), high = screenPoint(camera,{x:half,y:-cross})
      expect(high.y).toBeGreaterThan(y)
      expect(low.y).toBeLessThan(h-bottom)
      expect(Math.min(low.x,high.x)).toBeGreaterThan(x)
      expect(Math.max(low.x,high.x)).toBeLessThan(w-right)
    }
  }
})
