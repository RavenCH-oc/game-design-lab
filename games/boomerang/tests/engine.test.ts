import { describe, expect, it } from 'vitest'
import {
  buffer, canStart, createBot, createState, gameInfo, limit, normalizeFrame, player,
  replay, settings as c, snapshot, step, view, warning,
} from '../index.ts'
import type { DuelSeat, Event, Frame, Move, State } from '../index.ts'
import { dist } from '../core/geometry.ts'

const right = { x: 1, y: 0 }, left = { x: -1, y: 0 }, down = { x: 0, y: 1 }
const act = (kind: Move, dir = right) => ({ action: { kind, dir } })
function wait(s: State, n: number) {
  for (let i = 0; i < n; i++) s = step(s).state
  return s
}
function near() {
  const s = createState(1, 'block')
  s.players[0].pos.x = -0.55
  s.players[1].pos.x = 0.55
  return s
}
function incoming(phase: 'out' | 'back' = 'out') {
  const s = createState(2, 'block')
  s.players[1].blade = { phase, age: 5, pos: { x: -1.42, y: 0 }, dir: left }
  if (phase === 'back') s.players[1].pos = { x: -2, y: 1.6 }
  return s
}

describe('武器與同步', () => {
  it('前搖、去程減速、短停、回程追蹤移動中的主人', () => {
    let s = createState(7, 'throw')
    s.players[1].pos = { x: 3, y: 4 }
    s = wait(step(s, { A: act('throw') }).state, c.windup - 1)
    expect(s.players[0].blade.phase).toBe('out')
    const start = s.players[0].pos
    const first = step(s).state
    s = wait(first, c.outgoing - 2)
    const last = step(s).state
    expect(dist(last.players[0].blade.pos, start)).toBeCloseTo(c.range)
    expect(dist(last.players[0].blade.pos, s.players[0].blade.pos)).toBeLessThan(dist(first.players[0].blade.pos, start))
    expect(last.players[0].blade.phase).toBe('hover')
    s = wait(last, c.hover)
    expect(s.players[0].blade.phase).toBe('back')
    for (let i = 0; i < 9; i++) s = step(s, { A: { move: down } }).state
    expect(s.players[0].blade.dir.y).toBeGreaterThan(0)
    s = wait(s, 70)
    expect(s.players[0].blade.phase).toBe('held')
  })
  it('出生直射撞牆，遠端站定召回，移動中斷，近身拾回', () => {
    let s = wait(step(createState(5), { A: act('throw') }).state, 35)
    expect(s.players[0].blade.phase).toBe('down')
    expect(s.result).toBeNull()
    const channel = step(s, { A: act('recall') }).state
    expect(step(channel, { A: { move: down } }).events).toContainEqual({ type: 'interrupt', id: 'A', reason: 'move' })
    expect(wait(channel, c.recall - 1).players[0].blade.phase).toBe('held')
    for (let i = 0; i < 26; i++) s = step(s, { A: { move: right } }).state
    expect(s.players[0].blade.phase).toBe('held')
  })
  it('正面格擋早於命中，反向無法格擋，回程也致死', () => {
    const n = step(incoming(), { A: act('slash') })
    expect(n.events).toContainEqual({ type: 'parry', id: 'A' })
    expect(n.state.players[1].blade.phase).toBe('down')
    expect(n.state.result).toBeNull()
    expect(step(incoming(), { A: act('slash', left) }).state.result?.reason).toBe('out')
    const s = incoming('back')
    s.players[1].blade.pos = { x: -2, y: -0.56 }
    expect(step(s).state.result?.reason).toBe('back')
  })
  it('引導時遭身體推離即中斷，沒有位移不會中斷', () => {
    const s = near()
    const [a, b] = s.players
    a.blade.phase = 'down'
    a.blade.pos = { x: 2, y: 4 }
    const channel = step(s, { A: act('recall') })
    expect(channel.state.players[0].stance?.kind).toBe('recall')
    b.pos.x = a.pos.x + 2 * c.radius
    const pushed = step(s, { A: act('recall'), B: { move: left } })
    expect(pushed.events).toContainEqual({ type: 'interrupt', id: 'A', reason: 'body' })
    expect(pushed.state.players[0].stance).toBeNull()
  })
  it('衝刺無無敵，末段可以斬擊', () => {
    expect(step(incoming(), { A: act('dash') }).state.result?.reason).toBe('out')
    const s = wait(step(createState(0, 'block'), { A: act('dash') }).state, 7)
    expect(canStart(s.players[0], 'slash')).toBe(true)
    const end = wait(step(s, { A: act('slash') }).state, 3)
    expect(end.result?.reason).toBe('slash')
  })
  it('雙斬、雙鏢及倒序儲存都同時結算', () => {
    const s = near(), input = { A: act('slash'), B: act('slash', left) }
    const first = step(s, input)
    s.players.reverse()
    const second = step(s, input)
    expect(first.events).toEqual(second.events)
    expect(first.state.result).toMatchObject({ winner: null, reason: 'double' })
    const both = wait(step(createState(1, 'throw'), { A: act('throw'), B: act('throw', left) }).state, 40)
    expect(both.result?.reason).toBe('double')
  })
  it('對換座位後反向攻擊結果跟隨出手者，空手踢擊在平地不致死', () => {
    for (const id of ['A', 'B'] as const) {
      const dir = id === 'A' ? right : left
      expect(step(near(), { [id]: act('slash', dir) }).state.result?.winner).toBe(id)
      const s = near()
      player(s, id).blade.phase = 'down'
      expect(step(s, { [id]: act('kick', dir) }).state.result).toBeNull()
    }
  })
  it('先預警再塌陷，時限最後一刻命中優先，終局不再前進', () => {
    const s = createState(0)
    s.tick = 1079
    expect(step(s).events[0]?.type).toBe('warning')
    expect(warning(1080)?.tick).toBe(1200)
    s.tick = 1199
    s.players[0].pos.x = -8
    expect(step(s).state.result?.reason).toBe('collapse')
    const t = near()
    t.tick = limit - 1
    expect(step(t, { A: act('slash') }).state.result?.reason).toBe('slash')
    const end = step(t).state
    expect(end.result?.reason).toBe('time')
    expect(step(end).state).toEqual(end)
  })
})

describe('輸入、隔離與回放', () => {
  it('非法、過大和缺席輸入不污染狀態', () => {
    expect(() => createState(NaN)).toThrow()
    const s = createState(9)
    for (const bad of [null, [], { B: false }, { A: { move: { x: Infinity, y: NaN } } },
      { A: act('throw', { x: 1e99, y: 1 }) }, { B: { action: { kind: 'warp', dir: left } } }]) {
      expect(step(s, bad)).toEqual(step(s))
    }
    const f = normalizeFrame({ A: { move: { x: 10, y: 0 } } })
    expect(f.A.move).toEqual(right)
    expect(normalizeFrame(f)).toEqual(f)
    expect(step(s, { A: act('kick') }).events).toEqual([])
  })
  it('緩衝保留首招，逾期取消，持鏢狀態改變不能換招', () => {
    const s = createState(0)
    s.players[0].recovery = buffer + 1
    const pending = step(s, { A: act('slash') }).state
    const second = step(pending, { A: act('dash') }).state
    expect(wait(second, buffer - 1).players[0].stance?.kind).toBe('slash')
    expect(step(pending, { A: { cancel: true } }).state.pending).toEqual({})
    s.players[0].recovery++
    expect(wait(step(s, { A: act('slash') }).state, buffer + 2).players[0].stance).toBeNull()
    const t = wait(step(createState(0), { A: act('throw') }).state, c.windup - 2)
    const next = step(t, { A: act('slash') }).state
    expect(next.players[0].blade.phase).toBe('out')
    expect(step(next).state.pending).toEqual({})
    expect(step(next).events).toEqual([])
  })
  it('視野不洩漏種子、緩衝、路徑，外部改寫無效，再戰無殘留', () => {
    const initial = createState(123)
    const s = step(initial, { B: act('dash') }).state
    const publicState = view(s, 'A').world
    expect(Object.keys(publicState).sort()).toEqual(['brake', 'players', 'result', 'tick'])
    publicState.players[0].pos.x = 999
    expect(snapshot(s).players[0].pos.x).toBe(-6.5)
    expect(createState(123)).toEqual(initial)
    expect(snapshot(createState(999))).toEqual(snapshot(initial))
  })
  it('僅用公開視野逐刻決策，序列化後逐刻事件及完整結果相同', () => {
    let s = createState(42, 'throw')
    const bots = { A: createBot(1, 'fixed'), B: createBot(1, 'still') }
    const frames: Frame[] = [], events: Event[][] = []
    while (!s.result && s.tick < limit) {
      const act = (id: DuelSeat) => bots[id](view(s, id))
      const next = step(s, { A: act('A'), B: act('B') })
      frames.push(next.frame)
      events.push(next.events)
      s = next.state
    }
    const rec = { version: gameInfo.version, brake: s.brake, start: s.start, seed: 42, frames } as const
    expect(s.result?.winner).toBe('A')
    expect(replay(JSON.parse(JSON.stringify(rec)))).toEqual({ state: s, events })
    expect(() => replay(JSON.parse(JSON.stringify({ ...rec, version: 'bad' })))).toThrow()
    expect(() => replay({ ...rec, frames: [...frames, frames[0]!] })).toThrow()
  })
})
