import { expect, it } from 'vitest'
import { createBot, createState, createTrial, radii, snapshot, step, view, type Passage } from '../index.ts'
import { intercept } from '../ai/forecast.ts'
import { fly } from '../core/combat.ts'
import { Recap } from '../ui/recap.ts'
import { closestTicks, describePassage } from '../ui/ruling.ts'

const origin={x:0,y:0}, right={x:1,y:0}
const state=()=>createState(42,'throw','C150','harbor-1')
it('腳圈內的相同輸入，只有鏢心進入傷害界線才命中，雙向一致',()=>{
  for (const radius of Object.values(radii)) for (const side of [0,1] as const) {
    const s=createTrial(42,'throw','C150','harbor-1',{radius,tactics:'original'})
    const owner=s.players[side], target=side?s.players[0]:s.players[1]
    target.pos=origin
    owner.blade={phase:'out',age:0,dir:right,pos:{x:-0.36,y:0.556}}
    const trace: Passage[]=[]
    const next=step(s,{},[],trace)
    expect(next.state.result?.winner).toBe(radius===radii.A ? undefined : owner.id)
    if (!next.state.result) step(next.state,{},[],trace)
    expect(Math.min(...trace.map(t=>t.distance))).toBeCloseTo(Math.max(0.556,radius),10)
    expect(trace[0]?.owner).toBe(owner.id)
  }
})
it('相向掃過切線內側，兩端都在圈外仍命中',()=>{
  for (const radius of Object.values(radii)) {
    const s=state(),[a,b]=s.players
    b.pos={x:-0.25,y:0}
    a.blade={phase:'out',age:0,dir:right,pos:{x:-0.23,y:radius-1e-8}}
    const traces:Passage[]=[]
    const hit=fly(a,s.players,new Map([['A',a.pos],['B',origin]]),[],s.mapId,radius,traces)
    expect(hit?.targets).toEqual(['B'])
    expect(traces[0]?.fraction).toBeCloseTo(0.486,2)
  }
})
it('各組攔截威脅使用總判定距離並保留 7 cm 估計餘量',()=>{
  const foe=state().players[1]
  const risk=(y:number,r:number)=>intercept([{foe,armedAt:Infinity,path:[origin,origin],
    rays:[undefined,{from:{x:-0.1,y},delta:{x:0.2,y:0},until:1}]}],[origin,origin],0,'harbor-1',r).urgent
  expect(Object.values(radii).map(r=>risk(0.61,r))).toEqual([Infinity,1,1])
  expect(Object.values(radii).map(r=>risk(0.68,r))).toEqual([Infinity,Infinity,1])
})
it('最近刻依持鏢方、飛行段與回看視窗分開，停留無傷，格擋和接回可辨',()=>{
  const tape=new Recap(), start=snapshot(state())
  const sample: Passage={owner:'A',phase:'out',blade:right,center:origin,
    radius:0.49,distance:0.556,fraction:1,until:1,reason:'clear'}
  for (let tick=0;tick<=365;tick++) {
    const trace: Passage[]=[]
    if (tick>=3 && tick<=7) trace.push({...sample,distance:tick/10})
    if (tick===8) trace.push({...sample,phase:'hover',distance:0,reason:'hover'})
    if (tick>=9 && tick<=13) trace.push({...sample,phase:'back',distance:1.9-tick/10})
    if (tick===14) trace.push({...sample,owner:'B',reason:'hit'})
    if (tick===15 || tick===16) trace.push(sample)
    tape.remember({...start,tick},[],trace)
  }
  expect(tape.first).toBe(5)
  expect(closestTicks(tape,'A')).toEqual([5,13,15])
  expect(closestTicks(tape,'B')).toEqual([14])
  expect(describePassage(sample)).toContain('差 6.60 cm')
  expect(describePassage(tape.at(8).trace![0]!)).toContain('無傷害')
  for (const [reason,label] of [['parry','格擋'],['catch','接回'],['wall','撞柱'],['hit','命中']] as const)
    expect(describePassage({...sample,reason})).toContain(label)
})
it('同一可見狀態和種子可重建候選操作，簡單和普通保持原策略',()=>{
  for(const mode of ['easy','normal','hard','master'] as const) {
    const a=createBot(15,mode), b=createBot(15,mode)
    let s=createTrial(42,'throw','C150','harbor-1',{radius:radii.A,tactics:'commit'})
    while (!s.result && s.tick<100) {
      const vision=view(s,'B'), other=view(s,'B')
      if(mode==='easy'||mode==='normal') delete other.world.trial
      const plan=a(vision)
      expect(plan).toEqual(b(other))
      expect(vision).toEqual(view(s,'B'))
      s=step(s,{A:s.tick?{}:{action:{kind:'throw',dir:right}},B:plan}).state
    }
  }
})
