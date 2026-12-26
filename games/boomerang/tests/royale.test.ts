import { expect, it } from 'vitest'
import { canStart, normalizeFrame } from '../core/actions.ts'
import { limit, settings as c } from '../core/config.ts'
import { createState, other, player, recordReplay, replay, snapshot, step, view } from '../core/engine.ts'
import { dist, scale, sub, unit } from '../core/geometry.ts'
import { mapIds } from '../core/maps.ts'
import type { Fighter, Frame, Input, Move, Seat, State, Vec } from '../core/types.ts'

const seats = ['A', 'B', 'C', 'D'] as const
const left = { x: -1, y: 0 }, right = { x: 1, y: 0 }
const action = (kind: Move, dir: Vec = right): Input => ({ action: { kind, dir } })
const arena = () => createState(731, 'duel', 'C150', 'harbor-1', 4)

function place(s: State, id: Seat, x: number, y = 0) {
  const p = player(s, id)
  p.pos = p.blade.pos = { x, y }
  p.face = p.blade.dir = { ...right }
  return p
}

function empty(p: Fighter) {
  p.blade = { phase: 'down', age: 0, dir: left, pos: { x: -7, y: 5 } }
}

function permutations(values: readonly Seat[]): Seat[][] {
  if (!values.length) return [[]]
  return values.flatMap(id => permutations(values.filter(x => x !== id)).map(rest => [id, ...rest]))
}

// 將同一物理場面分給不同席位，再打亂儲存順序。比較每個實體的權威資料。
function variants(setup: (s: State, ids: Seat[]) => Partial<Record<Seat, Input>>) {
  const rows = permutations(seats).map(ids => {
    const s = arena(), inputs = setup(s, ids)
    const n = step(s, inputs)
    s.players.reverse()
    const reversed = step(s, inputs)
    expect(reversed.events).toEqual(n.events)
    for (const id of seats) expect(player(reversed.state, id)).toEqual(player(n.state, id))
    const winner = n.state.result?.winner
    return { fighters: ids.map(id => {
      const { id: seat, team, ...body } = player(n.state, id)
      return body
    }), reason: n.state.result?.reason, winner: winner ? ids.indexOf(winner) : null }
  })
  for (const row of rows) expect(row).toEqual(rows[0])
  return rows[0]!
}

it.each(mapIds)('%s 四人出生對角對稱且不在直射範圍，公開資訊可獨立重建', id => {
  const s = createState(7, 'duel', 'C150', id, 4)
  expect(s.players.map(p => p.id)).toEqual(seats)
  expect(new Set(s.players.map(p => p.team)).size).toBe(4)
  for (const p of s.players) {
    expect(p.blade.phase).toBe('held')
    expect(player(s, other(p.id)).pos).toEqual(scale(p.pos, -1))
    for (const q of s.players) if (p !== q) {
      expect(dist(p.pos, q.pos)).toBeGreaterThan(c.range + c.radius + c.blade)
    }
    const publicView = view(s, p.id)
    expect(publicView.self).toBe(p.id)
    expect(Object.keys(publicView.world).sort()).toEqual(['brake', 'mapId', 'players', 'result', 'tick'])
    player(publicView.world, p.id).pos.x = 999
    expect(p.pos.x).not.toBe(999)
  }
  expect(() => player(createState(7), 'C')).toThrow()
})

it('四席獨立出招，離席欄位只接受權威參數，完整事件可重播', () => {
  const all = { A: action('throw'), B: action('dash', left), C: action('slash'), D: action('throw', left) }
  expect(normalizeFrame(all)).toEqual({ A: all.A, B: all.B })
  expect(normalizeFrame(all, 4)).toEqual(all)
  const initial = arena()
  expect(step(initial, { leaving: ['B'] })).toEqual(step(initial))
  expect(() => step(createState(1), {}, ['A'])).toThrow()
  expect(() => step(initial, {}, ['X' as Seat])).toThrow()
  const frames: Frame[] = [], events = []
  let s = initial
  for (let tick = 1; tick <= 30; tick++) {
    const input = tick === 1 ? all : tick === 12 ? { C: action('throw') } : {}
    const n = step(s, input, tick === 3 ? ['D', 'D', 'C'] : tick === 30 ? ['A'] : [])
    if (tick === 1) expect(n.events.filter(e => e.type === 'action')).toHaveLength(4)
    if (tick === 3) {
      expect(n.frame.leaving).toEqual(['C', 'D'])
      expect(n.state.result).toBeNull()
      expect(player(n.state, 'D').dead).toBe('leave')
      expect(canStart(player(n.state, 'C'), 'throw')).toBe(false)
      expect(player(snapshot(n.state), 'D').stance).toBeNull()
    }
    if (tick >= 4) expect(n.events.some(e => 'id' in e && (e.id === 'C' || e.id === 'D'))).toBe(false)
    if (tick === 12) expect(n.frame.C).toEqual({})
    frames.push(n.frame)
    events.push(n.events)
    s = n.state
  }
  expect(s.result).toEqual({ winner: 'B', reason: 'leave',
    deaths: [{ id: 'A', cause: 'leave' }, { id: 'C', cause: 'leave' }, { id: 'D', cause: 'leave' }] })
  expect(step(s, all).state).toEqual(s)
  const saved = recordReplay(s, frames)
  expect(saved).toMatchObject({ mapId: 'harbor-1', seats: 4, version: 'arena-1' })
  expect(replay(JSON.parse(JSON.stringify(saved)))).toEqual({ state: s, events })
  expect(() => replay({ ...saved, frames: [...frames, frames[0]!] })).toThrow()
})

it('arena-1 正規化操作必須與回放人數相符，不能只改標頭後漏掉兩席', () => {
  const quartet = step(arena())
  const duel = step(createState(731, 'duel', 'C150', 'harbor-1'))
  const group = recordReplay(quartet.state, [quartet.frame])
  const pair = recordReplay(duel.state, [duel.frame])
  if (group.version !== 'arena-1' || pair.version !== 'arena-1') throw Error('回放版本錯誤')
  expect(() => replay({ ...group, seats: 2 })).toThrow()
  expect(() => replay({ ...pair, seats: 4 })).toThrow()
  expect(() => recordReplay(quartet.state, [duel.frame])).toThrow()
  expect(() => recordReplay(duel.state, [quartet.frame])).toThrow()
  expect(() => replay({ ...pair, frames: [{ ...duel.frame, leaving: ['A'] }] })).toThrow()
  expect(() => replay({ ...group, frames: [{ ...quartet.frame, leaving: ['X' as Seat] }] })).toThrow()
})

it('跨模式舊標頭、未知席及非正規化輸入不能無聲漏播', () => {
  const four = step(arena(), {}, ['C'])
  const pair = step(createState(731))
  const group = recordReplay(four.state, [four.frame])
  const old = recordReplay(pair.state, [pair.frame])
  for (const bad of [four.frame, { ...pair.frame, leaving: ['B' as const] }]) {
    expect(() => recordReplay(pair.state, [bad])).toThrow()
    expect(() => replay({ ...old, frames: [bad] })).toThrow()
    expect(() => replay({ version: 'island-2', seed: 731, start: 'duel', brake: 'A48', frames: [bad] })).toThrow()
    expect(() => replay({ version: 'island-1', seed: 731, start: 'duel', frames: [bad] })).toThrow()
  }
  for (const change of [{ E: {} }, { leaving: [] }, { leaving: ['C', 'C'] }, { leaving: ['D', 'C'] },
    { A: { cancel: true, ...action('slash') } }, { D: { move: { x: Infinity, y: 0 } } },
    { B: { aim: { x: 2, y: 0 } } }, { A: { action: { kind: 'jump', dir: right } } }]) {
    const bad = { ...four.frame, ...change } as Frame
    expect(() => recordReplay(four.state, [bad])).toThrow()
    expect(() => replay({ ...group, frames: [bad] })).toThrow()
  }
})

it('已離場或被擊倒不能重複離場或發招，當刻的出手仍可還原', () => {
  const first = step(arena(), { B: action('dash') }, ['B', 'C'])
  const second = step(first.state)
  const saved = recordReplay(second.state, [first.frame, second.frame])
  expect(replay(saved)).toEqual({ state: second.state, events: [first.events, second.events] })
  expect(first.events).toContainEqual({ type: 'action', id: 'B', kind: 'dash' })
  for (const change of [{ leaving: ['C' as const] }, { B: action('throw') }]) {
    expect(() => replay({ ...saved, frames: [first.frame, { ...second.frame, ...change }] })).toThrow()
  }
  const fall = step(arena(), { A: action('dash', left) })
  const frames = [fall.frame]
  let current = fall.state
  while (!player(current, 'A').dead && frames.length <= c.duration) {
    const next = step(current)
    frames.push(next.frame)
    current = next.state
  }
  expect(player(current, 'A').dead).toBe('fall')
  const record = recordReplay(current, frames)
  expect(() => replay({ ...record, frames: [...frames, { ...second.frame, leaving: ['A'] }] })).toThrow()
  expect(() => replay({ ...record, frames: [...frames, { ...second.frame, A: action('slash') }] })).toThrow()
})

it('不因欄位順序、空選填欄位、負零或近單位向量末位而拒絕合法回放', () => {
  const dir = { y: -0, x: 1 + 5e-13 }
  const input: Frame = { D: {}, C: {}, B: { move: undefined },
    A: { action: { dir, kind: 'throw' }, aim: dir }, leaving: undefined }
  const first = step(arena(), input)
  const saved = recordReplay(first.state, [input])
  expect(replay(saved).state).toEqual(first.state)
  expect(JSON.stringify(replay(JSON.parse(JSON.stringify(saved))).state)).toBe(JSON.stringify(first.state))
})

it('一把鏢先看所有人的最早接觸，同點雙中後落鏢，格擋可救下另一人', () => {
  const setup = (s: State, ids: Seat[]) => {
    const a = place(s, ids[0]!, -2)
    place(s, ids[1]!, 0, -0.36)
    place(s, ids[2]!, 0, 0.36)
    place(s, ids[3]!, 2)
    a.blade = { phase: 'out', age: 0, pos: { x: -0.50, y: 0 }, dir: right }
    return {}
  }
  const same = variants(setup)
  expect(same.fighters.map(f => f.dead)).toEqual([undefined, 'out', 'out', undefined])
  expect(same.fighters[0]!.blade.phase).toBe('down')
  expect(same.reason).toBeUndefined()
  const s = arena()
  setup(s, [...seats])
  const parried = step(s, { C: action('slash', left) })
  expect(parried.events).toContainEqual({ type: 'parry', id: 'C' })
  expect(parried.events.some(e => e.type === 'death')).toBe(false)
  place(s, 'B', 0.7)
  place(s, 'C', -0.3)
  player(s, 'A').blade.pos.x = -0.9
  expect(step(s).events).toEqual([{ type: 'death', id: 'C', cause: 'out' }])
})

it('同刻去回程、揮砍與離席不會讓射手席位覆寫死因', () => {
  const hit = variants((s, ids) => {
    const first = place(s, ids[0]!, -2)
    const second = place(s, ids[1]!, -2, 1)
    place(s, ids[2]!, 0)
    place(s, ids[3]!, 1)
    first.blade = { phase: 'out', age: 1, pos: { x: -0.58, y: 0 }, dir: right }
    second.blade = { phase: 'back', age: 18, pos: { x: 0.55, y: 0 }, dir: left }
    return { [ids[3]!]: action('slash', left) }
  })
  expect(hit.fighters[2]!.dead).toBe('out')
  const s = arena()
  place(s, 'A', 0)
  place(s, 'B', 1)
  const n = step(s, { A: action('slash') }, ['B', 'D', 'C'])
  expect(n.state.result).toMatchObject({ winner: 'A', reason: 'slash' })
  expect(player(n.state, 'B').dead).toBe('slash')
})

it('斜射穿過兩人中線時鏡射的接觸時間同刻相等，錯開 0.1 mm 則先到先中', () => {
  for (const angle of [0.02, 0.48, 1.14, 2.7]) {
    const axis = { x: Math.cos(angle), y: Math.sin(angle) }
    const normal = { x: -axis.y, y: axis.x }
    const s = arena()
    player(s, 'A').pos = scale(axis, -2)
    player(s, 'D').pos = scale(axis, 2)
    player(s, 'B').pos = scale(normal, -0.36)
    player(s, 'C').pos = scale(normal, 0.36)
    player(s, 'A').blade = { phase: 'out', age: 0, pos: scale(axis, -0.5), dir: axis }
    expect(step(s).events).toEqual([{ type: 'death', id: 'B', cause: 'out' }, { type: 'death', id: 'C', cause: 'out' }])
    player(s, 'C').pos = scale(normal, 0.3601)
    expect(step(s).events).toEqual([{ type: 'death', id: 'B', cause: 'out' }])
  }
})

it('同刻四人斬擊全滅，雙殺後另一對可繼續交戰，出局者無法擋鏢', () => {
  const wipe = variants((s, ids) => {
    const input: Partial<Record<Seat, Input>> = {}
    for (const [i, id] of ids.entries()) {
      const p = place(s, id, i % 2 ? 0.45 : -0.45, i < 2 ? 0.45 : -0.45)
      input[id] = action('slash', unit(scale(p.pos, -1)))
    }
    return input
  })
  expect(wipe).toMatchObject({ reason: 'double', winner: null })
  expect(wipe.fighters.every(p => p.dead === 'slash')).toBe(true)
  const s = arena()
  place(s, 'A', -0.5)
  place(s, 'B', 0.5)
  place(s, 'C', -2)
  place(s, 'D', 2)
  const n = step(s, { A: action('slash'), B: action('slash', left) })
  expect(n.state.result).toBeNull()
  let second = n.state
  for (let i = 0; i < 40 && !second.result; i++) second = step(second, i ? {} : { C: action('throw') }).state
  expect(second.result).toMatchObject({ winner: 'C', reason: 'out' })
  expect(second.result!.deaths.map(d => d.id)).toEqual(['A', 'B', 'D'])
})

it('相反踢力抵消但中斷引導，同向合力上限一次踢距', () => {
  const stopped = variants((s, ids) => {
    empty(place(s, ids[0]!, -0.9))
    empty(place(s, ids[1]!, 0.9))
    empty(place(s, ids[2]!, 0))
    place(s, ids[3]!, 0, -4)
    return { [ids[0]!]: action('kick'), [ids[1]!]: action('kick', left), [ids[2]!]: action('recall') }
  })
  expect(stopped.fighters[2]!.pos.x).toBeCloseTo(0)
  expect(stopped.fighters[2]!.stance).toBeNull()
  const together = variants((s, ids) => {
    empty(place(s, ids[0]!, -0.9, -0.4))
    empty(place(s, ids[1]!, -0.9, 0.4))
    place(s, ids[2]!, 0)
    place(s, ids[3]!, 0, -4)
    return { [ids[0]!]: action('kick'), [ids[1]!]: action('kick') }
  })
  expect(together.fighters[2]!.pos).toEqual({ x: c.force, y: 0 })
})

it('踢優先近身者，正對角度也相同才同時推，無人可因席位獲得優先', () => {
  for (const tied of [false, true]) {
    const k = variants((s, ids) => {
      empty(place(s, ids[0]!, -0.85))
      place(s, ids[1]!, 0, -0.4)
      place(s, ids[2]!, tied ? 0 : 0.2, 0.4)
      place(s, ids[3]!, 0, 4)
      return { [ids[0]!]: action('kick') }
    })
    expect(k.fighters[1]!.pos.x).toBeGreaterThan(1.5)
    expect(k.fighters[2]!.pos.x > 1.5).toBe(tied)
  }
})

it('四面同推與柱旁排隊不因座位分配而穿身或穿柱', () => {
  const square = variants((s, ids) => {
    const inputs: Partial<Record<Seat, Input>> = {}
    for (const [i, id] of ids.entries()) {
      const p = place(s, id, i % 2 ? c.radius : -c.radius, i < 2 ? c.radius : -c.radius)
      inputs[id] = { move: unit(scale(p.pos, -1)) }
    }
    return inputs
  })
  for (const p of square.fighters) for (const q of square.fighters) {
    if (p !== q) expect(dist(p.pos, q.pos)).toBeGreaterThanOrEqual(2 * c.radius - 1e-7)
  }
  const line = variants((s, ids) => {
    const inputs: Partial<Record<Seat, Input>> = {}
    for (const [i, id] of ids.entries()) {
      const p = place(s, id, 4.76 + 2 * c.radius * i)
      p.vel = scale(left, c.run)
      inputs[id] = { move: left }
    }
    return inputs
  })
  for (const [i, p] of line.fighters.entries()) {
    expect(p.pos.x).toBeGreaterThanOrEqual(4.76 - 1e-8)
    if (i) expect(sub(p.pos, line.fighters[i - 1]!.pos).x).toBeGreaterThanOrEqual(2 * c.radius - 1e-7)
  }
})

it('塌陷清除出局者的鏢，最後一刻仍可取勝或多人平手', () => {
  let s = arena()
  s.tick = 1199
  const a = place(s, 'A', -8)
  a.blade = { phase: 'out', age: 0, pos: { x: -0.52, y: 0 }, dir: right }
  place(s, 'B', 0)
  place(s, 'C', -1)
  place(s, 'D', 1)
  const n = step(s)
  expect(n.events).toEqual([{ type: 'shrink', tick: 1200 }, { type: 'death', id: 'A', cause: 'collapse' }])
  s = n.state
  s.tick = limit - 1
  expect(step(s).state.result).toMatchObject({ winner: null, reason: 'time' })
  const won = step(s, { C: action('slash') }, ['D'])
  expect(won.state.result).toMatchObject({ winner: 'C', reason: 'slash' })
  expect(won.events.at(-1)?.type).toBe('end')
  expect(step(won.state).events).toEqual([])
})

it('四席排隊同方向衝刺抵柱，整段保留碰撞間隔', () => {
  let s = arena()
  const input: Partial<Record<Seat, Input>> = {}
  for (const [i, id] of seats.entries()) {
    place(s, id, 4.76 + 2 * c.radius * i)
    input[id] = action('dash', left)
  }
  for (let i = 0; i < c.duration; i++) {
    s = step(s, i ? {} : input).state
    for (let j = 1; j < seats.length; j++) {
      const gap = s.players[j]!.pos.x - s.players[j - 1]!.pos.x
      expect(gap).toBeGreaterThanOrEqual(2 * c.radius - 1e-8)
    }
  }
})
