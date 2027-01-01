import { control } from './control.ts'
import { expect, it } from 'vitest'
import { createState, snapshot, step, type Event, type Input, type State } from '../index.ts'
import { decode, encode, version, modes, type Mode, type Response } from '../protocol.ts'
import { Room } from '../room.ts'
import { predict, Presentation } from '../ui/presentation.ts'
import { Diagnostics } from '../ui/diagnostics.ts'

const right = { x:1,y:0 }, down = { x:0,y:1 }
const slash: Input = { action:{ kind:'slash',dir:right } }

it('只有房主可選，換回同一模式也要重新確認，局中鎖定', () => {
  const room = new Room(0,() => 'test', control)
  const peer = { close() {},send() {} }
  room.attach(peer,0)
  room.attach(peer,0)
  room.select('B',room.match,'D')
  expect(room.mode).toBe('A')
  room.ready('A',room.match,0)
  room.select('A',room.match,'B')
  room.select('A',room.match,'A')
  expect(room.slots.A.ready).toBe(false)
  room.ready('B',room.match,0)
  room.ready('A',room.match,2)
  expect(room.phase).toBe('lobby')
  room.ready('B',room.match,2)
  expect(room.phase).toBe('play')
  room.select('A',room.match,'D')
  expect(room.mode).toBe('A')
  expect(decode(encode({ type:'ready',match:'x',revision:1 }))).toBeTruthy()
  for (const value of [{ type:'select',mode:'D+',v:2 },{ type:'ready' },{ type:'select',mode:'X' },{ type:'select',mode:'toString' },
    { type:'select',mode:'A',seat:'A' },{ type:'ready',revision:1,v:2 }]) {
    expect(decode(JSON.stringify({ v:version,match:'x',...value }))).toBeNull()
  }
})

for (const mode of Object.keys(modes) as Mode[]) {
  it(mode+' 常規快照、事件即送與重連原模式', () => {
    const room = new Room(0,() => 'id', control)
    const ticks: number[] = []
    const a = { close() {},send(m: Response) {
      if (m.type === 'world' && m.phase === 'play') {
        expect(m.mode).toBe(mode)
        ticks.push(m.world.tick)
      }
    } }
    room.attach(a,0)
    room.attach({close() {},send() {}},0)
    room.select('A',room.match,mode)
    room.ready('A',room.match,room.revision)
    room.ready('B',room.match,room.revision)
    room.input('A',{ type:'input',match:room.match,tick:0,seq:1,input:slash })
    for (let i=0;i<60;i++) room.advance(i*1000/60)
    expect(ticks.slice(0,2)).toEqual([0,1])
    expect(ticks.length).toBe(mode === 'B' ? 61 : 22)
    room.detach('A',a,1000)
    expect(room.attach(a,2000,room.slots.A.token)).toBe('A')
    room.publish()
    expect(ticks.at(-1)).toBe(60)
    expect(room.frames.filter(f => f.A.action)).toHaveLength(1)
  })
}

it('C 兩席與 D 遠端共用三刻時鐘，拒絕過期，停頓及換模式清空', () => {
  for (const mode of ['C','D','D+'] as const) {
    const screen = new Presentation()
    const a = snapshot(createState(42)), b = structuredClone(a)
    b.tick = 3
    for (const p of b.players) p.pos.y = 0.18
    screen.receive(mode,a,[],0,0)
    screen.receive(mode,b,[],0,50)
    screen.receive(mode,a,[],0,52)
    const view = screen.draw(75,b)
    expect(view.players[0].pos.y).toBeCloseTo(mode==='C' ? 0.09 : 0.18)
    expect(view.players[1].pos.y).toBeCloseTo(0.09)
    expect(a.players[0].pos.y).toBe(0)
    expect(b.players[1].pos.y).toBe(0.18)
    screen.sent(1,slash,80)
    expect(screen.draw(301,b)).toEqual(b)
    expect(screen.pending).toBe(0)
    screen.receive('A',b,[],0,310)
    expect(screen.draw(311,b)).toBe(b)
  }
})

it('D 依經過刻數重演，急停、越坑與核心一致，確認不代表成功', () => {
  const world = snapshot(createState(1))
  const history = [{ seq:1,at:0,input:{ move:down } },{ seq:2,at:100,input:{} }]
  let s = createState(1)
  for (let i=0;i<9;i++) s = step(s,{ A:i<6 ? { move:down } : {} }).state
  expect(predict(world,history,140).pos).toEqual(s.players[0].pos)
  expect(predict(world,history,140).vel.y).toBe(0)
  const dash: Input = { action:{kind:'dash',dir:right} }
  const across = createState(1,'dash')
  across.players[1].pos.y = -3
  const p = predict(snapshot(across),[{ seq:1,at:0,input:dash }],185)
  let actual = across
  for (let i=0;i<12;i++) actual = step(actual,{ A:i ? {} : dash }).state
  expect(p.pos).toEqual(actual.players[0].pos)
  expect(p.pos.x).toBeGreaterThan(1)
  const screen = new Presentation()
  screen.receive('D',world,[],0,0)
  screen.sent(1,slash,1)
  expect(screen.draw(2,world).players[0].stance?.kind).toBe('slash')
  const rejected = { ...world,tick:3 }
  screen.receive('D',rejected,[],1,50)
  expect(screen.pending).toBe(0)
  expect(screen.draw(51,rejected).players[0].stance).toBeNull()
  expect(world.players[0].stance).toBeNull()
  screen.sent(2,dash,60)
  screen.receive('D',rejected,[],1,65,true)
  expect(screen.draw(66,rejected)).toBe(rejected)
  expect(screen.pending).toBe(0)
})

it('飛鏢折返、格擋、碰柱、召回、接拾、擊退、落地與塌陷不連錯軌跡', () => {
  const seen = new Set<string>()
  function trace(s: State, input: Input, ticks: number) {
    const screen = new Presentation()
    screen.receive('C',snapshot(s),[],0,0)
    for (let i=1;i<=ticks;i++) {
      const next = step(s,{ A:i===1 ? input : {} })
      s = next.state
      if (i%3 && !next.events.length) continue
      const w = snapshot(s), now = i*1000/60
      screen.receive('C',w,next.events,0,now)
      const view = screen.draw(now,w)
      if (next.events.some(e => e.type !== 'action' && e.type !== 'warning')) expect(view).toEqual(w)
      for (const e of next.events) seen.add(e.type)
      for (const p of view.players) seen.add(p.blade.phase)
      if (s.result) break
    }
    return s
  }
  const thrown: Input = { action:{ kind:'throw',dir:right } }
  const s = createState(1,'throw')
  s.players[1].pos.y = 4
  trace(s,thrown,160)
  trace(trace(createState(1),thrown,40),{ action:{kind:'recall',dir:right} },50)
  const near = createState(1,'block')
  near.players[1].blade = { phase:'out',age:5,pos:{x:-1.42,y:0},dir:{x:-1,y:0} }
  trace(near,slash,5)
  for (const type of ['wall','recalled','parry','out','hover','back','catch']) expect(seen.has(type)).toBe(true)
  const cases: Event[] = [{type:'push',id:'B'},{type:'pickup',id:'A'},{type:'land',id:'B',how:'fix'},
    {type:'shrink',tick:1200},{type:'death',cause:'fall',id:'B'}]
  for (const event of cases) {
    const screen = new Presentation(), a = snapshot(createState(1)), b = structuredClone(a)
    b.tick = 3
    b.players[0].pos.y = 1
    screen.receive('C',a,[],0,0)
    screen.receive('C',b,[event],0,50)
    expect(screen.draw(51,b)).toEqual(b)
  }
})

it('診斷區分重畫、位置與快照，靜止及背景斷窗', () => {
  const stats = new Diagnostics('A')
  stats.frame(right,0,0)
  stats.sent({move:down},10)
  for (let n=0;n<=120;n++) {
    const now = 10+n*10
    if (n%5===0) stats.packet(n,now,now)
    stats.frame({x:Math.floor(n/5)+1,y:0},now,0)
  }
  stats.pause(1210)
  stats.frame(right,3000,0)
  expect(stats.values(3000)).toMatchObject({ changes:20, longest:50, delay:50, raf95:10, gap95:50 })
})
