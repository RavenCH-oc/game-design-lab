import { createState, snapshot, step } from '../index.ts'
import type { Mode } from '../protocol.ts'
import { Presentation } from '../ui/presentation.ts'

export const rates = [60,90,120,144,165,240]

// 固定 30 ms 單程，收包、輸入、繪製同時發生時依序處理。
export function straight(mode: Mode, fps: number) {
  const screen = new Presentation(), frame = { move:{ x:0,y:1 } }
  let state = createState(42), world = snapshot(state)
  const actions: { at:number, order:number, run:()=>void }[] = []
  const positions: number[] = []
  screen.receive(mode,world,[],0,0)
  for (let tick=1;tick<=60;tick++) {
    const at = tick*1000/60
    if (tick>=3 && tick%2) actions.push({ at,order:1,run:()=>screen.sent((tick-1)/2,frame,at) })
    state = step(state,tick>=5 ? { A:frame } : {}).state
    if (tick%3===0) {
      const w = snapshot(state)
      actions.push({ at:at+30,order:0,run() {
        world = w
        screen.receive(mode,w,[],Math.max(0,Math.floor((tick-3)/2)),at+30)
      } })
    }
  }
  for (let i=0;i<=fps;i++) {
    const at = i*1000/fps
    actions.push({ at,order:2,run() { positions.push(screen.draw(at,world).players[0].pos.y) } })
  }
  actions.sort((a,b)=>a.at-b.at || a.order-b.order).forEach(a=>a.run())
  const deltas = positions.slice(1).map((p,i)=>p-positions[i]!).filter((_,i)=>(i+1)*1000/fps>300)
  return { reverse:deltas.filter(v=>v < -0.001).length, frames:deltas.length, positions }
}
