import { expect, it } from 'vitest'
import { createBot, createState, snapshot, step, view, type Input } from '../index.ts'
import { Recap } from '../ui/recap.ts'
import { practiceAdvice } from '../ui/practice.ts'

function play(start: 'block'|'dash', input: (tick: number)=>Input, seed=42) {
  let s=createState(seed,start)
  const level=start==='block'?'fixed':'still'
  const bot=createBot(Math.imul(seed,2654435761),level)
  const tape=new Recap()
  tape.remember(snapshot(s))
  while (s.tick<57 && !s.result) {
    const out=step(s,{A:input(s.tick+1),B:bot(view(s,'B'))})
    s=out.state
    tape.remember(snapshot(s),out.events)
  }
  return {s,tape,advice:practiceAdvice(start,level,tape)}
}
function slash(angle=0): Input {
  const r=angle*Math.PI/180
  return {action:{kind:'slash',dir:{x:Math.cos(r),y:Math.sin(r)}}}
}

it('第一鏢過中線的時刻落在操作窗內，只對定點練習的原地落敗提示時間',()=>{
  const {tape,s,advice}=play('block',()=>({}))
  expect(s.tick).toBe(57)
  expect(advice).toMatchObject({window:{first:48,last:57}})
  expect(tape.at(48).view.players[1].blade.pos.x).toBeGreaterThan(0)
  expect(tape.at(49).view.players[1].blade.pos.x).toBeLessThan(0)
  expect(practiceAdvice('duel','fixed',tape)).toBeUndefined()
  expect(practiceAdvice('block','normal',tape)).toBeUndefined()
  expect(practiceAdvice('block','fixed',new Recap())).toBeUndefined()
  const walk=play('block',t=>t===2?{move:{x:0,y:1}}:{})
  expect(walk.s.result?.reason).toBe('out')
  expect(walk.advice).toBeUndefined()
})

it('站定面向正前，第 1～57 刻各揮砍一次，只有第 48～57 刻可以擋下',()=>{
  for (let press=1;press<=57;press++) {
    const {s,advice}=play('block',t=>t===press?slash():{})
    if (press<48) {
      expect(s.result?.reason).toBe('out')
      expect(advice?.tip).toContain('早了 '+(48-press)+' 刻')
    } else {
      expect(s.result).toBeNull()
      expect(s.players[1].blade.phase).toBe('down')
      expect(advice).toBeUndefined()
    }
  }
})

it('操作窗各刻逐項檢查正負角度邊界，偏出扇形才提示改方向',()=>{
  for (const angle of [-180,-65.001,-65,-64.999,64.999,65,65.001,180]) {
    for (let press=48;press<=57;press++) {
      const {s,advice}=play('block',t=>t===press?slash(angle):{},43)
      if (Math.abs(angle)<=65) {
        expect(s.result).toBeNull()
        expect(advice).toBeUndefined()
      } else {
        expect(s.result?.reason).toBe('out')
        expect(advice?.tip).toContain('時機對了')
      }
    }
  }
})

it('定點越坑衝刺接近戰，區分互推落敗、反向、同刻雙殺與成功接招',()=>{
  const playDash=(press:number,angle=0)=>play('dash',t=>t===1?{action:{kind:'dash',dir:{x:1,y:0}}}:t===press?slash(angle):{})
  expect(playDash(0).advice?.tip).toContain('別等落地')
  expect(playDash(7,180).advice?.tip).toContain('對準紅方')
  expect(playDash(11).advice?.tip).toContain('同刻出局')
  for(let press=2;press<=10;press++) {
    const {s,advice}=playDash(press)
    expect(s.result).toMatchObject({winner:'A',reason:'slash'})
    expect(advice).toBeUndefined()
  }
})
