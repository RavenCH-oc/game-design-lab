import { deepStrictEqual } from 'node:assert'
import { it, expect } from 'vitest'
import { createTrial, radii, recordReplay, replay, snapshot, step, type Passage, type Frame } from '../index.ts'
import { dist } from '../core/geometry.ts'
import { edgeExample } from '../ui/edge-example.ts'
import { battleFit, coverPoints, screenPoint, worldPoint } from '../ui/projection.ts'
import { heights, planePoint } from '../ui/plane.ts'
import { projected } from './projection3d.mjs'

it('正交矩陣獨立投影高度，對照畫布、鏢身和絕對反解，位移與地面保持原值',()=>{
  for (const [w,h,touch] of [[1280,720,false],[360,740,true],[800,360,true],[820,610,true],[320,568,true]] as const) {
    const cam=battleFit({x:17,y:39,width:w-34,height:h-120},touch,h>w)
    const render=projected(cam,w,h)
    for (const height of Object.values(heights)) {
      for (const point of [{x:-4,y:3},{x:2,y:0},{x:1,y:-4}]) {
        const onScreen=render(point,0,height)
        const lifted=planePoint(point,cam,height)
        expect(dist(screenPoint(cam,lifted),onScreen)).toBeLessThan(1e-9)
        expect(dist(render(lifted,0.19+height),onScreen)).toBeLessThan(1e-9)
        expect(dist(planePoint(worldPoint(cam,onScreen),cam,-height),point)).toBeLessThan(1e-9)
        const motion={x:14,y:-27}
        const destination=worldPoint(cam,{x:onScreen.x+motion.x,y:onScreen.y+motion.y})
        const delta=worldPoint(cam,motion,true)
        expect(dist(planePoint(destination,cam,-height),{x:point.x+delta.x,y:point.y+delta.y})).toBeLessThan(1e-9)
        expect(planePoint(point,cam,0)).toBe(point)
      }
    }
  }
})

// 固定操作組只換呈現，跨越三檔反覆讀取座標，再比對每一個世界、事件和掃掠分刻。
for (const [name,offset,shot] of [
  ['直投',0.518,'straight'],['擦身',0.61,'straight'],['回程',0.78,'return'],['撞柱',0,'wall'],
] as const) it('固定 B 正規化輸入與回放一致 · '+name,()=>{
  const wall=shot==='wall'
  const frames:Frame[]=wall ? Array.from({length:60},(_,i)=>i ? {A:{},B:{}} :
    {A:{action:{kind:'throw',dir:{x:1,y:-0.17}}},B:{}}) : edgeExample(radii.B,offset,shot).frames
  const cam=battleFit({x:0,y:0,width:1280,height:720},false,false)
  function run(height:number) {
    let state=createTrial(42,wall?'block':'throw','C150',wall?'island-3':'aurora-1',{radius:radii.B,tactics:'original'})
    const actions:Frame[]=[], history=[], trace:Passage[]=[]
    for (const frame of frames) {
      const n=step(state,frame,[],trace)
      state=n.state
      const view=snapshot(state)
      const points=coverPoints(cam,view.players,view.tick,{},height)
      const blade=view.players[0].blade
      if (blade.phase!=='held') {
        const pos=blade.phase==='down'?blade.pos:planePoint(blade.pos,cam,height)
        deepStrictEqual(points[1],pos)
      }
      history.push([state,n.events])
      actions.push(n.frame)
    }
    const record=recordReplay(state,actions)
    const restored=replay(JSON.parse(JSON.stringify(record)))
    deepStrictEqual(restored.state,state)
    deepStrictEqual(restored.events,history.map(row=>row[1]))
    expect(record).not.toHaveProperty('plane')
    expect(trace.at(-1)?.reason).toBe(wall?'wall':shot==='return'||offset===0.518?'hit':'catch')
    return {history,trace,record}
  }
  const control=run(heights.P0)
  deepStrictEqual(run(heights.P1),control)
  deepStrictEqual(run(heights.P2),control)
})
