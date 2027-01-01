import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { runTrial, seats, type Trial } from './arena-link.ts'
import { createState, replay, snapshot, step } from '../index.ts'
import { Presentation } from '../ui/presentation.ts'

const duel: Trial = {mode:'D+',attacker:'A',exercise:'windup',wait:10,link:{kind:'even',rtt:150}}
it('呈現樣本、權威動作與回覆各自計時，B 和 D+ 的離手後格擋窗一致',()=>{
  const {row:r}=runTrial(duel)
  expect([r.aVisible-r.aPress,r.aServer-r.aPress,r.aConfirm-r.aPress]).toEqual([0,5,10])
  expect(r.parry).toBeGreaterThan(0)
  for (const wait of [0,8,9]) for (const mode of ['B','D+'] as const) {
    const {row}=runTrial({...duel,mode,wait,exercise:'blade'})
    expect(row.parry>=0).toBe(wait<=8)
    if (wait===9) expect(row.victor).toBe('attack')
  }
})

it('交換位置兩席同時投、斬都能同刻擊中，踢與斬同刻保留兩種結果',()=>{
  for (const attacker of seats) for (const exercise of ['trade','slash','kick'] as const) {
    const {row}=runTrial({...duel,attacker,exercise,wait:0})
    expect(row.aServer).toBe(row.bServer)
    if (exercise==='kick') {
      expect(row.push).toBe(row.end)
      expect(row.victor).toBe('defend')
    } else expect(row.reason).toBe('double')
  }
})
it('非對稱先送達者能先命中，預測顯示不會令取消的招式變成命中',()=>{
  for (const kind of ['a25','a75'] as const) {
    const {row}=runTrial({...duel,exercise:'slash',wait:0,link:{rtt:150,kind}})
    expect(row.aVisible).toBe(row.bVisible)
    expect(row.victor).toBe(kind==='a25'?'attack':'defend')
    expect(Math.min(row.aServer,row.bServer)).toBe(-1)
  }
})
it('三筆公開樣本所列動作能重建攻防與終局',()=>{
  for (const exercise of ['windup','slash','kick'] as const) {
    const record=JSON.parse(readFileSync(new URL('../trials/arena/replay-'+exercise+'.json',import.meta.url),'utf8'))
    const sample=runTrial({...duel,exercise,wait:exercise==='windup'?10:0},true)
    expect(replay(record)).toEqual(replay(sample.record!))
  }
})

it('短斷流候選只保留前景中的 D+，不延後權威、終局、逾時或重設',()=>{
  const base=createState(4019,'duel','C150','harbor-1')
  const world=snapshot(base)
  const next=snapshot(step(base,{A:{move:{x:1,y:0}}}).state)
  function setup(allow=true, mode:'D+'|'D'|'B'|'C'='D+') {
    const display=new Presentation(allow)
    display.receive(mode,world,[],0,0)
    display.sent(1,{move:{x:1,y:0}},5)
    const last=display.draw(190,world)
    return {display,last}
  }
  const {display,last}=setup()
  expect(last.players[0].pos.x).toBeGreaterThan(world.players[0].pos.x)
  expect(display.draw(210,world)).toBe(last)
  expect(display.held).toBe(true)
  display.sent(2,{action:{kind:'slash',dir:{x:1,y:0}}},215)
  expect(display.pending).toBe(2)
  display.receive('D+',next,[],2,220)
  expect(display.draw(225,next).players[0].pos).toEqual(next.players[0].pos)
  expect(display.held).toBe(false)
  expect(display.pending).toBe(0)
  const expired=setup().display
  for (const ms of [245,320,321]) expired.draw(ms,world)
  expect(expired.held).toBe(false)
  expect(expired.pending).toBe(0)
  for (const [allow,mode] of [[false,'D+'],[true,'D'],[true,'B'],[true,'C']] as const) {
    const d=setup(allow,mode).display
    expect(d.draw(210,world)).toBe(world)
    expect(d.held).toBe(false)
  }
  for (const end of [false,true]) {
    const d=setup().display
    d.draw(210,world)
    if (end) d.receive('D+',next,[],1,215,true)
    else d.reset()
    expect(d.held).toBe(false)
    expect(d.draw(220,next)).toBe(next)
  }
  expect(setup().display.draw(310,world)).toBe(world)
})
it('250 ms 停頓下前景短暫定格可以少一次回拉，換席與重播均不受影響',()=>{
  for (const attacker of seats) for (const rtt of [150,200]) {
    const trial:Trial={...duel,attacker,exercise:'move',link:{kind:'stall',rtt}}
    const reference=runTrial(trial,true)
    const held=runTrial({...trial,hold:true},true)
    expect(held.record).toEqual(reference.record)
    expect(held.row).toEqual(reference.row)
    expect(held.metric.maxJump).toBeLessThan(reference.metric.maxJump-.2)
    expect(held.held).toBeGreaterThan(0)
    expect(held.residual).toBe(reference.residual)
  }
})
