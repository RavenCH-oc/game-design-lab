import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { createState, snapshot, type Event } from '../index.ts'
import { Presentation } from '../ui/presentation.ts'
import { Diagnostics } from '../ui/diagnostics.ts'
import { rates, straight } from './straight.ts'

const reference = JSON.parse(readFileSync(new URL('../trials/network/d-control.json',import.meta.url),'utf8'))
for (const [i,fps] of rates.entries()) {
  it(fps+' FPS 原 D 每幀等於舊版，D+ 同幀起步且定速無可見逆移', () => {
    const d = straight('D',fps), plus = straight('D+',fps)
    expect(d).toEqual(reference[i])
    expect(plus.reverse).toBe(0)
    expect(plus.positions.findIndex(y=>y>0.001)).toBe(d.positions.findIndex(y=>y>0.001))
    expect(plus.positions.at(-1)!).toBeGreaterThan(4)
  })
}
it('D+ 必要反向、撞柱及中斷立即生效，不沿用舊移動', () => {
  const screen = new Presentation(), w = snapshot(createState(42))
  const p = w.players[0]
  p.pos = { x:-4.77,y:0 }
  p.vel = { x:5,y:0 }
  screen.receive('D+',w,[],0,0)
  screen.sent(1,{move:{ x:1,y:0 }},1)
  for (let i=1;i<40;i++) expect(screen.draw(i,w).players[0].pos.x).toBeLessThanOrEqual(-4.76+1e-9)
  screen.sent(2,{move:{ x:-1,y:0 }},40)
  expect(screen.draw(199,w).players[0].pos.x).toBeLessThan(-4.76)
  screen.reset()
  expect(screen.pending).toBe(0)
  expect(screen.draw(200,w)).toBe(w)
  expect(screen.correction).toBeUndefined()
})
it('D+ 受踢及縮圈不延後，終局不保留偏移或動作', () => {
  const events: Event[] = [{ type:'push',id:'B' },{type:'shrink',tick:1200}]
  for (const event of events) {
    const screen = new Presentation(), w = snapshot(createState(42))
    screen.receive('D+',w,[],0,0)
    screen.sent(1,{move:{x:0,y:1}},1)
    const next = structuredClone(w)
    next.tick = 3
    next.players[0].pos.y = -0.1
    screen.receive('D+',next,[event],1,42)
    expect(screen.draw(45,next)).toEqual(next)
    screen.sent(2,{action:{kind:'dash',dir:{x:0,y:1}}},46)
    screen.receive('D+',next,[],1,49,true)
    expect(screen.draw(50,next)).toBe(next)
    expect(screen.pending).toBe(0)
  }
})
it('局後分組分開計算實際逆移與校正，主動轉向另起觀察窗', () => {
  const stats = new Diagnostics('D+'), self = createState(42).players[0]
  self.vel = {x:0,y:5}
  stats.sent({move:{x:0,y:1}},0)
  stats.frame({x:0,y:2},305,0,self)
  stats.adjust({raw:0.05,applied:0.02})
  stats.frame({x:0,y:1.99},310,0,self)
  stats.sent({move:{x:0,y:-1}},312)
  stats.frame({x:0,y:2.01},315,0,self)
  expect(stats.summary(320)).toContain('D+ ·')
  expect(stats.summary(320)).toContain('滿速逆移 1/1 幀 · 10.0 mm')
  expect(stats.summary(320)).toContain('校正 20.0 mm')
})
