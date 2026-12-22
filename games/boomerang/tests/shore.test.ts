import { expect, it } from 'vitest'
import {
  createBot, createState, gameInfo, launchPreview, legacyVersion, normalizeFrame, player, recordReplay,
  replay, settings as c, step, view, type Brake, type Replay, type Seat, type Vec,
} from '../index.ts'
import { add, bounds, dist, scale, sub, wall, zero } from '../core/geometry.ts'
import { canStand, nearestStand, recoveryPath } from '../core/recovery.ts'

const right = { x: 1, y: 0 }, left = { x: -1, y: 0 }, down = { x: 0, y: 1 }
const action = (kind: string, dir = right) => ({ action: { kind, dir } })

it.each([['A48', 0.22], ['B90', 0.10], ['C150', 1 / 24]] as const)(
  '%s 兩席等速放手，空地煞停距離及距坑 0.20 m 的結果', (brake, distance) => {
    for (const x of [4, 1.25]) {
      let s = createState(43, 'dash', brake)
      for (const [p, sign] of [[s.players[0], -1], [s.players[1], 1]] as const) {
        p.pos.x = x * sign
        p.vel.x = -c.run * sign
        expect(view(s, p.id).world.brake).toBe(brake)
      }
      while (s.tick < 10 && !s.result) s = step(s).state
      if (x === 1.25 && brake === 'A48') {
        expect(s.tick).toBe(5)
        expect(s.result?.reason).toBe('double')
      } else {
        expect(s.result).toBeNull()
        for (const p of s.players) {
          expect(x - Math.abs(p.pos.x)).toBeCloseTo(distance, 10)
          expect(p.vel).toEqual(zero())
        }
      }
    }
  })

function deflect(owner: Seat) {
  const dir = owner === 'A' ? right : left, other = owner === 'A' ? left : right
  return Array.from({ length: 17 }, (_, i) => normalizeFrame({
    [owner]: i === 0 ? action('throw', dir) : {},
    [owner === 'A' ? 'B' : 'A']: i < 7 ? { move: other } : i === 11 ? action('slash', other) : {},
  }))
}

it('同一組 seed 43 操作保留舊落點，新版補岸、換座與陣列順序都可回放', () => {
  for (const id of ['A', 'B'] as const) {
    const frames = deflect(id), sign = id === 'A' ? 1 : -1
    const record = { seed: 43, start: 'dash' as const, frames }
    const old = replay({ ...record, version: legacyVersion })
    expect(old.state.brake).toBe('A48')
    expect(player(old.state, id).blade.pos.x).toBeCloseTo(sign * 0.02)
    expect(old.events[16]?.map(e => e.type)).toEqual(['parry'])
    expect(recordReplay(old.state, frames)).not.toHaveProperty('brake')
    for (const brake of ['A48', 'B90', 'C150'] as const) {
      const run = replay({ ...record, version: gameInfo.version, brake })
      const previous = replay({ ...record, version: 'island-2', brake })
      expect(previous.events).toEqual(run.events)
      expect(player(previous.state, id).blade).toEqual(player(run.state, id).blade)
      const blade = player(run.state, id).blade
      expect(blade).toMatchObject({ phase: 'down', pos: { x: sign * 1.05, y: 3 } })
      const shore = run.events[16]?.[1]
      if (shore?.type !== 'shore') throw Error('未彈回')
      expect(shore.id).toBe(id)
      expect(shore.path[0]!.x).toBeCloseTo(player(run.state, id === 'A' ? 'B' : 'A').pos.x - sign * c.block)
      if (brake === 'A48') expect(shore.path[0]).toEqual(player(old.state, id).blade.pos)
      expect(shore.path.at(-1)).toEqual(blade.pos)
      expect(replay(JSON.parse(JSON.stringify(recordReplay(run.state, frames))))).toEqual(run)
      let s = createState(43, 'dash', brake)
      s.players.reverse()
      for (const frame of frames) s = step(s, frame).state
      expect(player(s, id)).toEqual(player(run.state, id))
      // 對手仍在岸邊，能守鏢。陪練取得公開落點，無路直走時按正常規則引導。
      expect(dist(player(s, id === 'A' ? 'B' : 'A').pos, blade.pos)).toBeLessThan(c.groundPickup)
      expect(step(s).events).toEqual([])
      const bot = createBot(43, 'fixed')
      for (let i = 0; i < c.recall; i++) s = step(s, { [id]: bot(view(s, id)) }).state
      expect(player(s, id).blade.phase).toBe('held')
    }
  }
})

it('回放不可偷用預設、混用版本或插入未知煞車', () => {
  const s = createState(1)
  expect(s.brake).toBe('C150')
  const r = recordReplay(s, [])
  expect(r).toMatchObject({ version: 'island-3', brake: 'C150' })
  for (const extra of [{ version: 'island-4' }, { version: 'island-2', brake: undefined }, { version: legacyVersion }, { brake: undefined },
    { brake: 90 }, { brake: 'constructor' }]) {
    expect(() => replay({ ...r, ...extra } as Replay)).toThrow()
  }
  expect(() => createState(1, 'duel', 'bogus' as Brake)).toThrow()
  expect(() => recordReplay(s, [normalizeFrame({})])).toThrow()
})

it('坑心等距固定取小 x 再小 y，岸距剛好 0.64、碰柱、淺坑和圈外一步內不移鏢', () => {
  const b = bounds(0)
  expect(nearestStand({ x: 0, y: 3 }, b)).toEqual({ x: -1.05, y: 3 })
  for (const sign of [1, -1]) {
    const bank = { x: sign * 1.05, y: 3 }
    for (const pos of [{ x: sign * 0.41, y: 3 }, { x: 0, y: sign * 2.2 },
      { x: sign * 2.37, y: 0 }, { x: sign * 9.64, y: 1 }]) expect(recoveryPath(pos, b)).toBeNull()
    const deep = { x: sign * 0.40999, y: 3 }
    expect(recoveryPath(deep, b)).toEqual([deep, bank])
    const s = createState(21, 'dash')
    s.players[0].pos = bank
    Object.assign(s.players[0].blade, { phase: 'down', pos: { x: sign * 0.41, y: 3 } })
    s.players[1].pos = { x: -sign * 3, y: 3 }
    expect(step(s).events).toContainEqual({ type: 'pickup', id: 'A' })
  }
})

it('縮圈重查原地落鏢，繞柱移到圓弧和岸線交點，下一刻才可拾回', () => {
  const s = createState(7, 'block')
  s.tick = 2519
  const from = { x: 6.5, y: 0 }
  // 模擬從場外飛回、在圈外落地的鏢。
  Object.assign(s.players[0].blade, { phase: 'down', pos: from })
  Object.assign(s.players[1].blade, { phase: 'down', pos: { x: -3.1, y: 1.6 } })
  const target = nearestStand(from, bounds(2520))
  expect(target.x).toBe(2.8)
  expect(target.y).toBeCloseTo(-Math.sqrt(1.31 ** 2 - 0.65 ** 2))
  s.players[0].pos = target
  const n = step(s)
  expect(n.events.map(e => e.type)).toEqual(['shrink', 'shore'])
  expect(n.state.players[1].blade.pos).toEqual(s.players[1].blade.pos)
  expect(n.state.players[0].blade).toMatchObject({ phase: 'down', pos: target })
  const event = n.events[1]!
  if (event.type !== 'shore') throw Error('未彈回')
  expect(event.path.length).toBeGreaterThan(2)
  for (const [i, p] of event.path.entries()) {
    if (i) expect(wall(event.path[i - 1]!, sub(p, event.path[i - 1]!), c.blade).time).toBe(Infinity)
  }
  expect(step(n.state).events).toEqual([{ type: 'pickup', id: 'A' }])
})

it('所有場地分期取樣，僅步行不可及時修正，沿途避柱', () => {
  for (const size of c.stages) for (let i = -20; i <= 20; i++) for (let j = -12; j <= 12; j++) {
    const pos = { x: i / 2, y: j / 2 }
    if (c.pillars.some(p => dist(pos, p) < c.pillar + c.blade)) continue
    const path = recoveryPath(pos, size)
    if (!path) {
      expect(dist(pos, nearestStand(pos, size))).toBeLessThanOrEqual(c.shoreReach + 1e-9)
      continue
    }
    expect(canStand(path.at(-1)!, size)).toBe(true)
    expect(dist(pos, path.at(-1)!)).toBeGreaterThan(c.shoreReach)
    for (let k = 1; k < path.length; k++) {
      const a = path[k - 1]!, d = sub(path[k]!, a)
      expect(wall(a, d, c.blade).time).toBe(Infinity)
    }
  }
})

it('前搖預覽與逐刻出手一致，含停步、滿速橫移、加速、煞車和柱面滑動', () => {
  for (const brake of ['A48', 'B90', 'C150'] as const) {
    for (const [vel, move] of [[zero(), zero()], [scale(down, 5), down], [zero(), down],
      [scale(down, 5), zero()], [scale(right, 5), right]] as const) {
      let s = createState(0, 'duel', brake)
      s.players[0].pos = { x: -5, y: 0.2 }
      s.players[0].vel = vel
      const p = s.players[0]
      const predicted = launchPreview(p, move, s.tick, s.brake)
      if (move === down && vel.y) expect(dist(predicted.pos, add(p.pos, down, 0.75))).toBeLessThan(1e-9)
      if (!vel.y && !vel.x && !move.y) expect(predicted.pos).toEqual(p.pos)
      for (let i = 0; i < c.windup; i++) {
        expect(launchPreview(s.players[0], move, s.tick, brake)).toEqual(predicted)
        s = step(s, { A: { move, ...(i ? {} : action('throw')) } }).state
      }
      expect(s.players[0].blade).toMatchObject({ phase: 'out', pos: predicted.pos })
    }
  }
})

it('預覽連招會等越坑衝刺或近戰結束，塌陷則標示失足', () => {
  for (const kind of ['dash', 'slash']) {
    let s = createState(99, 'dash')
    s.players[1].pos = { x: -4, y: -3 }
    s = step(s, { A: action(kind) }).state
    if (kind === 'dash') while (s.tick < 7) s = step(s).state
    const prediction = launchPreview(s.players[0], zero(), s.tick, s.brake)
    expect(prediction.fall).toBe(false)
    s = step(s, { A: action('throw') }).state
    while (s.tick < 24 && s.players[0].blade.phase === 'held') s = step(s).state
    expect(s.players[0].blade).toMatchObject({ phase: 'out', pos: prediction.pos })
  }
  const s = createState(99)
  s.players[0].pos = { x: -8, y: 0 }
  expect(launchPreview(s.players[0], zero(), 1199, s.brake).fall).toBe(true)
})

it('緩衝中的召回只啟動一次，額外輸入、過期與主動撤回都回報原因', () => {
  const s = createState(77)
  Object.assign(s.players[0].blade, { phase: 'down', pos: { x: -7, y: 3 } })
  let dash = step(s, { A: action('dash') }).state
  const recall = { A: action('recall') }
  let waiting = step(dash, recall).state
  expect(step(waiting, recall).events).toContainEqual({ type: 'recallRejected', id: 'A', reason: 'occupied' })
  expect(step(waiting, { A: { cancel: true } }).events).toContainEqual({ type: 'recallRejected', id: 'A', reason: 'canceled' })
  while (waiting.tick < waiting.pending.A!.until) waiting = step(waiting).state
  expect(step(waiting).events).toContainEqual({ type: 'recallRejected', id: 'A', reason: 'expired' })
  while (dash.tick < 8) dash = step(dash).state
  waiting = step(dash, recall).state
  while (waiting.tick < c.duration) waiting = step(waiting).state
  expect(step(waiting).events).toEqual([{ type: 'action', kind: 'recall', id: 'A' }])
})

it.each(['island-2', 'island-3'] as const)('%s 引導期間保留 42 刻及中斷原因，無效召回有拒絕原因', version => {
  const { state: s } = replay({ version, seed: 1, start: 'block', brake: 'B90', frames: [] })
  const recall = action('recall')
  expect(step(s, { A: recall }).events).toContainEqual({ type: 'recallRejected', id: 'A', reason: 'unavailable' })
  Object.assign(s.players[0].blade, { phase: 'down', pos: { x: -5, y: 3 } })
  expect(step(s, { A: { ...recall, move: right } }).events).toContainEqual({ type: 'recallRejected', id: 'A', reason: 'moving' })
  const a = step(s, { A: recall }).state
  expect(a.players[0].stance?.left).toBe(41)
  for (const [input, reason] of [[{ move: right }, 'move'], [{ cancel: true }, 'cancel']] as const) {
    expect(step(a, { A: input }).events).toContainEqual({ type: 'interrupt', id: 'A', reason })
  }
  a.players[1].pos = { x: -1.3, y: 0 }
  expect(step(a).events).toContainEqual({ type: 'interrupt', id: 'A', reason: 'body' })
  Object.assign(a.players[1].blade, { phase: 'down', pos: { x: 5, y: 3 } })
  expect(step(a, { B: action('kick', left) }).events).toContainEqual({ type: 'interrupt', id: 'A', reason: 'kick' })
})
