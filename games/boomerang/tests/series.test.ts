import { it, expect } from 'vitest'
import { deepStrictEqual } from 'node:assert/strict'
import { canStart, canTurn, createSeries, createState, createTrial, normalizeFrame, player, recordReplay,
  replay, replayTimeline, rules, seriesIds, snapshot, step, type Frame, type LocalInput, type Move,
  type Passage, type Series, type State } from '../index.ts'
import { expand } from '../record.ts'
import { decode } from '../protocol.ts'
import { dist } from '../core/geometry.ts'
import { fly } from '../core/combat.ts'
import { forecast } from '../ai/forecast.ts'

const right={x:1,y:0}, left={x:-1,y:0}, up={x:0,y:-1}
const act=(kind:Move,dir=right)=>({action:{kind,dir}})
const turn={turn:true} as const
const start=(series:Series)=>createSeries(42,'block','aurora-1',series)
function until(s:State,t:number) {
  while (s.tick<t && !s.result) s=step(s).state
  return s
}
function launch(series:Series) {
  return step(start(series),{A:act('throw',up)}).state
}

for (const id of seriesIds) {
  const fast=id==='S1'||id==='S4', spend=id==='S3'||id==='S4'
  const ticks=fast?40:48
  it(id+' 離手前搖、逐刻中點、全程 7.2 m、九刻自然停留與公開預測',()=>{
    let s=until(launch(id),8)
    expect(s.players[0].stance?.left).toBe(1)
    s=step(s).state
    expect(s.players[0].blade.phase).toBe('out')
    const trace:Passage[]=[]
    const prediction=forecast(s.players[0],ticks+12,s)
    for(let i=0;i<ticks+10;i++){
      const from=s.players[0].blade.pos
      s=step(s,{},[],trace).state
      const b=s.players[0].blade, ray=prediction.rays[i+1]
      if(i<ticks) {
        const expected=(fast?16.2:13.5)-(fast?10.8:9)*(i+0.5)/ticks
        expect(dist(b.pos,from)*60).toBeCloseTo(expected,10)
        expect(ray?.delta.y).toBeCloseTo(-expected/60,10)
      } else if(i<ticks+9) {
        expect(b.pos.y).toBeCloseTo(-7.2,10)
        expect(ray).toBeUndefined()
        expect(trace.at(-1)?.phase).toBe('hover')
      } else {
        expect(ray?.delta.y).toBeCloseTo(4/60,10)
        expect(b.pos.y).toBeCloseTo(-7.2+4/60,10)
      }
    }
    expect(trace.filter(v=>v.phase==='out')).toHaveLength(ticks)
    expect(trace.filter(v=>v.phase==='hover')).toHaveLength(9)
  })
  for(const owner of ['A','B'] as const) it(id+' '+owner+' 4 m 直投及衝刺接斬，格擋後保持原鎖定',()=>{
    const target=owner==='A'?'B':'A', dir=owner==='A'?right:left, reverse=owner==='A'?left:right
    const shot=act('throw',dir)
    const hit=until(step(start(id),{[owner]:shot}).state,30)
    expect([hit.tick,hit.result?.winner,hit.result?.reason]).toEqual([fast?24:27,owner,'out'])
    let s=step(start(id),{[owner]:shot,[target]:act('dash',reverse)}).state
    s=step(until(s,8),{[target]:act('slash',reverse)}).state
    const contact=step(until(s,10))
    expect(contact.events).toContainEqual({type:'parry',id:target})
    expect(contact.events).toContainEqual({type:'pickup',id:owner})
    expect(contact.state.tick).toBe(11)
    if (!spend) {
      expect(contact.state.result).toMatchObject({reason:'slash',winner:target})
      return
    }
    s=contact.state
    for(let i=11;i<=15;i++){
      const p=player(s,target)
      expect(s.result).toBeNull()
      expect(p.recovery).toBe(36-i)
      if (i<15) {
        expect(p.stance).toMatchObject({spent:true,left:15-i})
        expect(canStart(p,'throw')).toBe(false)
      } else expect(p.stance).toBeNull()
      s=step(s).state
    }
    expect(canStart(player(until(s,34),target),'slash')).toBe(false)
    expect(step(until(s,35),{[target]:act('slash',reverse)}).state.result).toMatchObject({reason:'slash',winner:target})
  })
  it(id+' 未格擋的雙殺與回程格擋，順序不看席位陣列',()=>{
    const s=start(id), [a,b]=s.players
    a.pos={x:-0.6,y:0}; b.pos={x:0.6,y:0}
    expect(step(s,{A:act('slash'),B:act('slash',left)}).state.result?.reason).toBe('double')
    a.blade={phase:'back',pos:{x:1.72,y:0},age:10,dir:left}
    // 對手面朝右接回程，投手在左側，不能同時砍到。
    const result=step(s,{B:act('slash')})
    expect(result.events).toContainEqual({type:'parry',id:'B'})
    expect(!!result.state.players[1].stance?.spent).toBe(spend)
    expect(result.state.players[0].blade.phase).toBe('down')
    s.players.reverse()
    const other=step(s,{B:act('slash')})
    expect(other.events).toEqual(result.events)
    expect(player(other.state,'B')).toEqual(result.state.players[1])
  })
}

for (const id of ['S2','S4'] as const) {
  for (const owner of ['A','B'] as const) it(id+' '+owner+' 第 11／12 刻、連按、取消、三刻無傷、移動接鏢',()=>{
    let s=step(start(id),{[owner]:act('throw',up)}).state
    const attempt=(input:LocalInput)=>step(s,{[owner]:input})
    expect(attempt(turn).frame[owner]).toEqual({})
    s=until(s,20)
    expect(player(s,owner).blade.age).toBe(11)
    expect(attempt(turn).frame[owner]).toEqual({})
    s=attempt(turn).state
    expect(s.pending[owner]).toBeUndefined()
    const p=player(s,owner)
    expect(canTurn(p,s.series)).toBe(true)
    expect(forecast(p,6,s).rays[1]).toBeDefined()
    expect(attempt({...turn,cancel:true}).frame[owner]).toEqual({cancel:true})
    expect(attempt({...turn,...act('kick')}).frame[owner]?.turn).toBeUndefined()
    expect(attempt({}).state.players.find(q=>q.id===owner)!.blade.age).toBe(13)
    const trace:Passage[]=[]
    for(let i=0;i<3;i++){
      const n=step(s,{[owner]:{...turn,move:right}},[],trace)
      expect(n.events.filter(e=>e.type==='turn')).toHaveLength(i?0:1)
      expect(n.frame[owner]?.turn).toBe(i?undefined:true)
      s=n.state
      const b=player(s,owner).blade
      expect(b.pos).toEqual(p.blade.pos)
      expect(b.turnAt).toBe(12)
      if(!i) {
        const predicted=forecast(player(s,owner),4,s)
        expect(predicted.rays[1]).toBeUndefined()
        expect(predicted.rays[2]).toBeUndefined()
        expect(predicted.rays[3]).toBeDefined()
      }
    }
    expect(trace.map(t=>t.phase)).toEqual(['hover','hover','hover'])
    expect(player(s,owner).blade.phase).toBe('back')
    const next=attempt(turn)
    expect(next.frame[owner]?.turn).toBeUndefined()
    expect(player(next.state,owner).blade.dir.x).toBeGreaterThan(0)
    expect(player(until(next.state,90),owner).blade.phase).toBe('held')
  })
  it(id+' 最後一次可折返的去程，已自然停留、接回都無法再發',()=>{
    const last=until(launch(id),9+rules(id).outgoing-1)
    expect(step(last,{A:turn}).events).toContainEqual({type:'turn',id:'A'})
    const natural=step(last).state
    expect(natural.players[0].blade.phase).toBe('hover')
    expect(step(natural,{A:turn}).frame.A).toEqual({})
    expect(step(until(natural,140),{A:turn}).frame.A).toEqual({})
  })
  it(id+' 撞柱落地後折返失效，原地召回仍需 42 刻',()=>{
    let s=createSeries(42,'duel','harbor-1',id)
    s=until(step(s,{A:act('throw')}).state,30)
    expect(s.players[0].blade.phase).toBe('down')
    expect(step(s,{A:turn}).frame.A).toEqual({})
    s=step(s,{A:act('recall')}).state
    expect(until(s,71).players[0].stance?.left).toBe(1)
    expect(step(until(s,71)).events).toContainEqual({type:'recalled',id:'A'})
  })
}

it('同刻兩席都能折返。已排隊的第二腳優先，取消後不補送折返',()=>{
  const launches={A:act('throw',up),B:act('throw',up)}
  const ready=until(step(start('S4'),launches).state,21)
  const both=step(ready,{A:turn,B:turn})
  expect(both.events).toEqual([{type:'turn',id:'A'},{type:'turn',id:'B'}])
  const kicking=step(until(launch('S2'),13),{A:act('kick')}).state
  const pending=step(until(kicking,20),{A:act('kick')}).state
  expect(pending.pending.A?.command.kind).toBe('kick')
  const second=step(pending,{A:turn})
  expect(second.frame.A).toEqual({})
  expect(second.events).toEqual([])
  const canceled=step(second.state,{A:{cancel:true,...turn}})
  expect(canceled.state.pending.A).toBeUndefined()
  expect(step(canceled.state).state.players[0].blade.phase).toBe('out')
})

it('折返停留不追溯撤銷命中或格擋，也不傷害當刻進入鏢心的目標',()=>{
  const ready=until(step(start('S2'),{A:act('throw')}).state,21)
  const hit=until(ready,27)
  expect(step(hit,{A:turn}).state.result?.reason).toBe('out')
  const parried=until(step(ready,{B:act('slash',left)}).state,24)
  expect(player(parried,'A').blade.phase).toBe('down')
  expect(step(parried,{A:turn}).frame.A).toEqual({})
  ready.players[1].pos={...ready.players[0].blade.pos}
  const stopped=step(ready,{A:turn})
  expect(until(stopped.state,24).result).toBeNull()
  expect(until(stopped.state,25).result?.reason).toBe('back')
})

it('牆先擋下時不消耗攻擊，格擋先到才消耗',()=>{
  for(const x of [3.75,3.25]){
    const s=createSeries(42,'block','island-3','S3'), [a,b]=s.players
    a.blade={phase:'out',age:0,pos:{x:2.3,y:0},dir:right}
    b.pos={x:3.1,y:0}
    b.stance={kind:'slash',left:3,dir:left}
    const trace:Passage[]=[]
    fly(a,s.players,new Map([['A',a.pos],['B',{x,y:0}]]),[],s.mapId,0.58,trace,s.series)
    expect(trace[0]?.reason).toBe(x>3.5?'wall':'parry')
    expect(!!b.stance.spent).toBe(x<3.5)
  }
})

it('S0 與舊版 B 同一輸入每刻相同，交錯執行不污染其他局',()=>{
  let s=start('S0'), control=createTrial(42,'block','C150','aurora-1',{radius:0.58,tactics:'original'})
  let variant=start('S4')
  for(let t=0;t<130;t++){
    const input=t===0 ? {A:act('throw',up)} : t===21 ? {A:turn} : {}
    const n=step(s,input)
    variant=step(variant,input).state
    const old=step(control,input)
    deepStrictEqual(n,old)
    s=n.state; control=old.state
  }
})

it('新舊全量、壓縮、逐刻回看與竄改紀錄隔離',()=>{
  for(const id of seriesIds){
    let s=start(id)
    const frames:Frame[]=[], events=[]
    for(let t=0;t<70;t++){
      const n=step(s,t===0?{A:act('throw',up)}:t===21?{A:turn}:{})
      frames.push(n.frame); events.push(n.events); s=n.state
    }
    const rec=recordReplay(s,frames)
    const {frames:_,...info}=rec
    const changes=frames.map((f,i)=>[i,f]).filter((_,i)=>!i || JSON.stringify(frames[i])!==JSON.stringify(frames[i-1]))
    const compressed=JSON.parse(JSON.stringify({...info,ticks:s.tick,result:s.result,changes}))
    for(const r of [rec,expand(compressed)]) {
      deepStrictEqual(replay(r),{state:s,events})
      deepStrictEqual(replayTimeline(r).at(-1)?.view,snapshot(s))
    }
    for(const patch of [{series:'S9'},{seats:4},{trial:{...s.trial,series:'S4'}},{version:'arena-1'}]){
      expect(()=>replay({...rec,...patch} as typeof rec)).toThrow()
    }
    if(id!=='S0') {
      expect(()=>replay({...rec,version:'flight-1'} as typeof rec)).toThrow()
      expect(()=>replay({...rec,brake:'A48'} as typeof rec)).toThrow()
    }
    frames[6]!.A=turn
    expect(()=>replay(rec)).toThrow()
    expect(()=>recordReplay(s,frames)).toThrow()
  }
  expect(normalizeFrame({A:turn},4).A).toEqual({})
  for(const count of [2,4] as const) {
    const s=createState(1,'duel','C150',undefined,count)
    expect(step(s,{A:turn}).frame.A).toEqual({})
    expect(()=>step({...s,series:'S2'})).toThrow()
  }
  const packet={v:4,type:'input',match:'x',seq:1,tick:1,input:act('throw')}
  expect(decode(JSON.stringify(packet))).not.toBeNull()
  for(const input of [turn,{series:'S4'},act('turn' as Move)]) {
    expect(decode(JSON.stringify({...packet,input}))).toBeNull()
  }
  const old=recordReplay(step(createState(1)).state,[{A:{},B:{}}])
  for(const extra of [turn,{series:'S4'},{spent:true},{turnAt:12}]) {
    expect(()=>replay({...old,...extra} as typeof old)).toThrow()
    expect(()=>replay({...old,frames:[{A:{},B:{},...extra}]})).toThrow()
    expect(()=>createTrial(1,'duel','C150','harbor-1',{radius:0.58,tactics:'original',...extra})).toThrow()
  }
})
