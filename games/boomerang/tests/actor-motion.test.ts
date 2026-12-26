import { expect, it } from 'vitest'
import { createState, replayTimeline, snapshot, step } from '../index.ts'
import type { Input, Snapshot } from '../index.ts'
import { Motions } from '../ui/motion.ts'
import { moments, motionRecord, type Case } from './motion-fixtures.ts'

const east={x:1,y:0}, west={x:-1,y:0}, north={x:0,y:-1}
function sample(motions: Motions, s: Snapshot, i=0) {
  const p=s.players[i]!
  return motions.sample(p,s.tick/60,p.face,-10,s.result?.winner===p.id,!!p.dead)
}

for (const key of Object.keys(moments) as Case[]) {
  it('命中與收勢保留有效出招方向並準時歸還朝向 · '+key,()=>{
    const [start,last,after]=moments[key]
    const physical=(sign:1|-1)=>replayTimeline(motionRecord(key,sign)).map(({view,events})=>({
      positions:view.players.map(p=>p.pos),events,result:view.result,
    }))
    expect(physical(1)).toEqual(physical(-1))
    for (const sign of [1,-1] as const) {
      const tape=replayTimeline(motionRecord(key,sign))
      const motions=new Motions()
      const action = key==='launch'?'throw':key==='parry'?'parry':'kick'
      const direction = key==='launch' ? east : {x:.6,y:.8*sign}
      for (const {view,events} of tape.slice(0,after+1)) {
        const t=view.tick
        const before=JSON.stringify(view)
        if (events.length) motions.observe(view,events,t/60)
        const drawn=sample(motions,view)
        if (t>=start && t<=last) {
          expect(drawn).toMatchObject({action,dir:direction,held:key==='pickup'||key==='parry'})
          expect(drawn.progress).toBeGreaterThanOrEqual(0)
          expect(drawn.progress).toBeLessThan(1)
        }
        if (t>last) {
          expect(drawn.action).not.toBe(action)
          expect(drawn.dir).toEqual(view.players[0].face)
        }
        expect(JSON.stringify(view)).toBe(before)
      }
    }
  })
}

it('由施招中快照重接或回看，不需施招前的事件，不沿用舊局角度',()=>{
  const motions=new Motions()
  for (const key of ['late','parry'] as const) for (const sign of [-1,1] as const) {
    const tape=replayTimeline(motionRecord(key,sign))
    const [t]=moments[key]
    motions.clear()
    const previous=tape[t-1]!.view
    expect(previous.players[0].face).toEqual(north)
    motions.observe(previous,[],(t-1)/60)
    const at=tape[t]!
    motions.observe(at.view,at.events,t/60)
    expect(sample(motions,at.view).dir).toEqual({x:.6,y:.8*sign})
    motions.clear()
    expect(sample(motions,at.view).action).not.toBe(key==='late'?'kick':'parry')
  }
})

it('格擋後下一刻衝刺，接鏢後下一刻揮砍，皆不重播舊動作',()=>{
  for (const dash of [true,false]) {
    let state=createState(7,dash?'dash':'throw','C150','harbor-1')
    const motions=new Motions()
    for (let t=1;t<=(dash ? 30 : 112);t++) {
      const A: Input={}, B: Input={}
      if (t===1) A.action={kind:'throw',dir:dash ? east : north}
      if (dash && t===13) B.action={kind:'slash',dir:west}
      if (dash && t===20) B.action={kind:'dash',dir:north}
      if (!dash && t===103) A.action={kind:'slash',dir:east}
      const out=step(state,{A,B})
      state=out.state
      const view=snapshot(state)
      if (out.events.length) motions.observe(view,out.events,t/60)
      const pose=sample(motions,view,dash?1:0)
      if (dash && t===19) {
        expect(pose.action).toBe('parry')
        // D+ 預測出下一次衝刺時，尚未收到權威的 action 事件。
        const predicted={...view.players[1],dash:{dir:north,left:11}}
        expect(motions.sample(predicted,20/60,west,-10,false,false)).toMatchObject({action:'dash',dir:north})
      }
      if (dash && t>=20) expect(pose.action).toBe('dash')
      if (!dash && t===102) expect(pose.action).toBe('catch')
      if (!dash && t>=103) expect(pose.action).toBe(t<109?'slash':'idle')
    }
  }
})

it('飛鏢在外時墜落，四人清理鏢物件後不會演成拾回',()=>{
  let state=createState(7,'duel','C150','harbor-1',4)
  const motions=new Motions()
  for(let t=1;t<=76;t++) {
    const A: Input={}
    if(t===1) A.action={kind:'throw',dir:east}
    if(t>=10) A.move=west
    const out=step(state,{A})
    state=out.state
    const view=snapshot(state)
    motions.observe(view,out.events,t/60)
    if(t===42) expect(view.players[0].blade.phase).toBe('out')
    if(t>=43) {
      expect(view.players[0]).toMatchObject({dead:'fall',blade:{phase:'held'}})
      const pose=sample(motions,view)
      expect(pose).toMatchObject({action:'fall',held:false})
      expect(pose.progress).toBeCloseTo((t-43)/33)
    }
  }
})
