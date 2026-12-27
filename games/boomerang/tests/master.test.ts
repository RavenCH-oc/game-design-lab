import { it, expect } from 'vitest'
import { deepStrictEqual } from 'node:assert/strict'
import { createBot, createSeries, createState, other, recordReplay, replay, snapshot, step, view,
  type DuelSeat, type Frame, type Input, type Move, type Passage } from '../index.ts'
import { decode } from '../protocol.ts'
import { masterInput, masterMode } from '../ui/master.ts'
import { pilot, type Plan } from './master-pilot.ts'

const dir={x:-1,y:0}
const first=(seed:number)=>createSeries(seed,'duel','aurora-1','S2')
const master=(seed:number)=>createBot(Math.imul(seed,2654435761),'master')
it('僅 S2 單人大師可用，未知選項回原策略，舊封包拒收本機設定',()=>{
  expect(masterMode('S2','master','duel','M1')).toBe('M1')
  for(const invalid of [false,{},null,'G',1,'m1','M0']) expect(masterMode('S2','master','duel',invalid)).toBe('M0')
  for(const id of [undefined,'S0','S1','S3','S4'] as const) expect(masterMode(id,'master','duel','M1')).toBeUndefined()
  for(const mode of ['hard','easy','normal','fixed','sparring','still'] as const) {
    expect(masterMode('S2',mode,'duel','M1')).toBeUndefined()
  }
  for(const start of ['throw','dash','block'] as const) expect(masterMode('S2','master',start,'M1')).toBeUndefined()
  const packet={v:4,type:'input',match:'1',seq:1,tick:1,input:{aim:dir}}
  expect(decode(JSON.stringify(packet))).not.toBeNull()
  for (const field of [{masterMode:'M1'},{removed:[1]}]) {
    expect(decode(JSON.stringify({...packet,...field}))).toBeNull()
    expect(decode(JSON.stringify({...packet,input:{...packet.input,...field}}))).toBeNull()
  }
})

it('只移除指定席的揮砍，不改原輸出、其他招、玩家、舊版或四席',()=>{
  let calls=0
  for(const kind of ['throw','recall','kick','dash','slash',undefined] as (Move|undefined)[]) {
    const raw:Input=Object.freeze({move:{x:0,y:0.4},aim:dir,action:kind?{kind,dir}:undefined})
    const bot=masterInput(()=>{calls++;return raw},'B','M1')
    const before=calls
    for(const s of [createState(42),createState(42,'duel','C150','aurora-1',4),createSeries(42,'duel','aurora-1','S4')]) {
      expect(bot.decide(view(s,'B'))).toBe(raw)
    }
    expect(bot.decide(view(first(42),'A'))).toBe(raw)
    const result=bot.decide(view(first(42),'B'))
    if(kind==='slash') {
      expect(result).toStrictEqual({move:raw.move,aim:dir})
      expect(raw.action?.kind).toBe('slash')
    } else expect(result).toBe(raw)
    expect(calls-before).toBe(5)
    expect(bot.removed).toEqual(kind==='slash'?[1]:[])
  }
})

for(const seat of ['A','B'] as const satisfies readonly DuelSeat[]) {
  it(seat+' 原大師與 M0 逐刻一致，M1 首次攔截前相同，後續只依當局公開狀態決策',()=>{
    const foe=other(seat),seed=2001
    const raw=master(seed),control=masterInput(master(seed),foe,'M0')
    let calls=0
    const inner=master(seed), oracle=master(seed)
    const trial=masterInput(v=>{ calls++;return inner(v) },foe,'M1')
    const begin=()=>createSeries(seed,'block','aurora-1','S2')
    let m0=begin(),m1=begin(),original=begin()
    const script=pilot(seat,{plan:'close'}), test=pilot(seat,{plan:'close'})
    const frames:Frame[]=[]
    for(let tick=0;tick<240 && (!m0.result || !m1.result);tick++){
      let reference:ReturnType<typeof step>|undefined
      if(!m0.result) {
        const user=script(snapshot(m0))
        const a=step(original,{[seat]:user,[foe]:raw(view(original,foe))})
        const b=step(m0,{[seat]:user,[foe]:control.decide(view(m0,foe))})
        deepStrictEqual(a,b)
        reference=a
        original=a.state
        m0=b.state
      }
      if(!m1.result) {
        const actual=trial.decide(view(m1,foe)),expected=oracle(view(m1,foe))
        if(expected.action?.kind==='slash') delete expected.action
        deepStrictEqual(actual,expected)
        const n=step(m1,{[seat]:test(snapshot(m1)),[foe]:actual})
        expect(n.events.some(e=>'id' in e && e.id===foe && (e.type==='parry'||e.type==='action'&&e.kind==='slash'))).toBe(false)
        if(!trial.removed.length) deepStrictEqual(n,reference)
        else if (trial.removed[0]===n.state.tick) {
          const first={...reference!.frame[foe]}
          expect(first.action?.kind).toBe('slash')
          delete first.action
          deepStrictEqual(n.frame[foe],first)
          deepStrictEqual(n.frame[seat],reference!.frame[seat])
        }
        frames.push(n.frame)
        m1=n.state
      }
    }
    expect(calls).toBe(m1.tick)
    expect(trial.removed.length).toBeGreaterThan(0)
    expect(control.removed).toEqual([])
    const record=recordReplay(m1,frames)
    expect(record.version).toBe('series-1')
    expect(JSON.stringify(record)).not.toMatch(/masterMode|M1|removed/)
    deepStrictEqual(replay(record).state,m1)
    expect(masterInput(master(seed),foe,'M1').removed).toEqual([])
  })
  it(seat+' 先掃掠再推開，第 117 刻回程命中，三種單項移除均敗',()=>{
    for(const [plan,end] of [['combo',117],['noKick',171],['natural',202],['center',201]] as const satisfies readonly [Plan,number][]) {
      const foe=other(seat), script=pilot(seat,{plan}), ai=master(4001)
      let s=first(4001)
      while(!s.result && s.tick<240) {
        const traces:Passage[]=[]
        const n=step(s,{[seat]:script(snapshot(s)),[foe]:ai(view(s,foe))},[],traces)
        s=n.state
        if (plan!=='combo') continue
        const t=s.tick, ray=traces.find(r=>r.owner===seat)
        if (t===56 || t===66 || t===78) expect(n.events).toContainEqual({type:'action',id:t===56?foe:seat,kind:t===66?'dash':'throw'})
        if (t===64 || t===86) expect(n.events).toContainEqual({type:'launch',id:t===64?foe:seat})
        if (t===109) expect(n.events).toContainEqual({type:'turn',id:seat})
        if (t===116) {
          expect(ray?.reason).toBe('clear')
          expect(ray?.distance).toBeCloseTo(2.40569,4)
          expect(n.events).toContainEqual({type:'push',id:seat})
        }
        if (t===117) {
          expect(ray).toMatchObject({reason:'hit',phase:'back'})
          expect(ray?.distance).toBeCloseTo(0.5691057,6)
        }
      }
      expect(s.tick).toBe(end)
      expect(s.result).toMatchObject(plan==='combo'?{winner:seat,reason:'back'}:{winner:foe,reason:'slash'})
    }
  })
}
