import { createState, createTrial, radii, settings, step, snapshot,
  type DuelTrial, type Frame, type Input, type Passage } from '../index.ts'
import type { Moment } from './recap.ts'

// 只用正常移動到達指定幾何，不改出生點。C150 可在一刻煞停 2.4 m/s，
// 前三刻加速合計 3.6 m/s，剩餘整刻均速前進。兩段之間先煞停。
function walk(x: number, y: number): Input[] {
  const d = Math.hypot(x,y)
  const remaining = d * 60 - 3.6
  const count = Math.ceil(remaining / 2.4)
  const k = remaining / count / settings.run / d
  return [...Array<Input>(count+3).fill({move:{x:x*k,y:y*k}}), {}]
}

export type EdgeCase = 'sequence'|'straight'|'adjusted'|'return'

// 極光台中央保留直投淨空。換席時左右反射，將相同動作分配給對側。
export function edgeExample(radius: DuelTrial['radius'], offset=0.518, shot:EdgeCase='sequence', swap=false) {
  let state = radius===radii.A ? createState(42,'throw','C150','aurora-1') :
    createTrial(42,'throw','C150','aurora-1',{radius,tactics:'original'})
  const frames:Frame[]=[], moments:Moment[]=[{view:snapshot(state),events:[]}]
  const sign=swap?-1:1, id=swap?'B':'A'
  function tick(thrower:Input={}, target:Input={}) {
    const trace:Passage[]=[]
    const n=step(state,swap ? {A:target,B:thrower}:{A:thrower,B:target},[],trace)
    state=n.state
    frames.push(n.frame)
    moments.push({view:snapshot(state),events:n.events,trace})
  }
  const start=settings.starts.throw
  // 出生點直走會擦到外柱，先移到內側通道再轉向。
  const actor=[...walk(sign*(start.x-1.5),0),...walk(0,4-start.y),...walk(sign*1.5,0)]
  const rival=[...walk(0,-start.y),...walk(sign*(offset-start.x),0)]
  for(let i=0;i<Math.max(actor.length,rival.length);i++) tick(actor[i],rival[i])
  const ready=state.tick
  const angles=shot==='sequence'?[0,0,2.8]:[shot==='adjusted'?2.8:0]
  for(const angle of angles) {
    if (state.result) break
    const tilt=angle*Math.PI/180
    tick({action:{kind:'throw',dir:{x:angle===0?0:sign*Math.sin(tilt),y:-Math.cos(tilt)}}})
    for(let t=1;t<180 && !state.result;t++) {
      tick(shot==='return' && t>=40 && t<68 ? {move:{x:sign*0.7,y:0}} : {})
      if (moments.at(-1)!.events.some(e=>e.type==='catch' && e.id===id)) break
    }
  }
  return {state,ready,frames,moments}
}
