import assert from 'node:assert/strict'
import { expect, it } from 'vitest'
import { forecast } from '../ai/forecast.ts'
import { chooseWalk, pathFor, stoppable } from '../ai/motion.ts'
import { profiles, levels } from '../ai/profiles.ts'
import { makeRoute } from '../ai/routes.ts'
import { nearestStand } from '../core/recovery.ts'
import { bounds, crossesVoid, length, scale, sub, wall, zero } from '../core/geometry.ts'
import { createState, createBot, getMap, mapIds, player, settings, snapshot, step, view, type Frame } from '../index.ts'
import { openGroup } from './ai-opening-report.ts'
import { rebuild, seatsFor } from './ai-opening-replay.ts'
import { experiment } from './ai-escape-bot.ts'

it('兩人強制保留原版逐刻決策，無坑四人不改尋路輸入', () => {
  for (const seats of [2, 4] as const) for (const map of [undefined, ...mapIds]) {
    if (seats === 4 && (!map || map === 'island-3' || map === 'kiln-1')) continue
    for (const mode of levels) {
      let state = createState(449, 'duel', 'C150', map, seats)
      const old = state.players.map((_, i) => createBot(i * 501031 + 47, mode))
      const test = state.players.map((_, i) => experiment(i * 501031 + 47, mode, 'route',
        seats === 2 && mode === 'normal' ? 'curveNormal' : 'base'))
      while (!state.result && state.tick < 320) {
        const frame: Frame = { A: {}, B: {} }
        for (const [i, p] of state.players.entries()) {
          if (p.dead) continue
          const a = old[i]!(view(state, p.id)), b = test[i]!(view(state, p.id))
          assert.deepEqual(a, b)
          frame[p.id] = a
        }
        state = step(state, frame).state
      }
    }
  }
}, 20_000)

it('刻初與刻末都站在地面，也不能漏掉中間短暫的穿坑路段', () => {
  const state = createState(189, 'duel', 'C150', 'island-3', 4)
  const a = player(state, 'A')
  a.pos = a.blade.pos = { x: 1.049, y: 1.899 }
  const world = snapshot(state)
  const self = player(world, 'A'), foe = player(world, 'B')
  const level = { ...profiles.normal, delay: 0, horizon: 1 }
  const target = forecast(foe, level.horizon, world)
  const motion = { self, world, level, move: zero(), side: 1, target, threats: [target], goal: foe.pos,
    distance: 0, dodge: true }
  const move = { x: 0.48, y: 0.64 }
  const previous = pathFor(motion, move)
  expect(previous).toHaveLength(2)
  expect(crossesVoid(previous[0]!, previous[1]!, bounds(1), world.mapId)).toBe(true)
  expect(player(step(state, { A: { move }, B: {} }).state, 'A').dead).toBe('fall')
  expect(stoppable(self, move, world)).toBe(false)
  expect(pathFor({ ...motion, checkSegments: true }, move)).toHaveLength(1)
})

it('同一個坑角局面，只剩兩人存活的混戰會繞行，雙人開局仍走舊路線', () => {
  for (const seats of [2, 4] as const) {
    const state = createState(181005, 'duel', 'C150', 'kiln-1', seats)
    const a = player(state, 'A'), b = player(state, 'B')
    a.pos = a.blade.pos = { x: 0.8001, y: -3.5154 }
    b.pos = b.blade.pos = { x: -6.5, y: -4 }
    for (const p of state.players.slice(2)) p.dead = 'out'
    const old = createBot(217, 'normal')
    const bots = (['segment', 'corner', 'route'] as const).map(route => experiment(217, 'normal', route))
    for (state.tick = 400; state.tick <= 405; state.tick++) {
      const baseline = old(view(state, 'A'))
      const inputs = bots.map(bot => bot(view(state, 'A')))
      if (seats === 2 || state.tick < 405) {
        for (const input of inputs) assert.deepEqual(input, baseline)
      } else {
        expect(length(baseline.move!)).toBe(0)
        expect(length(inputs[2]!.move!)).toBeCloseTo(profiles.normal.pace)
      }
    }
  }
})

it('四個坑的每個角由兩側接近時，都能選到不穿坑的前瞻方向，半轉後不變', () => {
  const stage = bounds(0)
  let seen = 0
  for (const id of mapIds) for (const h of getMap(id).holes) {
    const route = makeRoute(true)
    for (const x of [h.left, h.right]) for (const y of [h.top, h.bottom]) {
      const dx = x === h.left ? -1 : 1, dy = y === h.top ? -1 : 1
      const first = { x: x - dx * 0.06, y: y + dy * 0.001 }
      const second = { x: x + dx * 0.06, y: y - dy * 0.6 }
      for (const [a, b] of [[first, second], [second, first]] as const) {
        expect(crossesVoid(a, b, stage, id)).toBe(true)
        const target = route(a, b, zero(), 0, 1, id)
        expect(crossesVoid(a, target, stage, id)).toBe(false)
        expect(wall(a, sub(target, a), settings.radius, id).time).toBeGreaterThanOrEqual(1 - 1e-9)
        const opposite = route(scale(a, -1), scale(b, -1), zero(), 0, 1, id)
        expect(opposite.x).toBeCloseTo(-target.x, 10)
        expect(opposite.y).toBeCloseTo(-target.y, 10)
        seen++
      }
    }
  }
  expect(seen).toBe(32)
})

// 每個長停都重建一整局，再回到第 400 刻。分局檢查並逐一核對仍能行動的席位，
// 避免不同局的漏驗與重複剛好讓合計仍為 16。
const { rows, info } = openGroup('holdout')
const stalls = rows.filter(r => r.wait > 420)
const survivors: Record<string, string> = {
  'island-3/181003/D': 'A', 'island-3/181004/B': 'C', 'island-3/181005/A': 'BC',
  'island-3/181005/D': 'C', 'island-3/181015/C': 'BD', 'kiln-1/181005/A': 'D',
}
const sides = [-1, 1] as const
const key = (row: typeof stalls[number]) => [row.map, row.seed, row.seat].join('/')
it('六個已知長停涵蓋原來的 16 個席位與繞側方向組合', () => {
  expect(stalls.map(key).sort()).toEqual(Object.keys(survivors).sort())
  const checked = stalls.reduce((sum, row) => sum + survivors[key(row)]!.length * sides.length, 0)
  expect(checked).toBe(16)
})

for (const row of stalls) {
  it('六個已知長停的第 400 刻，兩種繞側方向都能從坑角走出 · '+key(row), () => {
    const checked: [string, number][] = []
    const recorded = rebuild(row, info), roster = seatsFor(row)
    let state = createState(row.seed, 'duel', 'C150', row.map, 4)
    for (const frame of recorded.frames.slice(0, 400)) state = step(state, frame).state
    const world = snapshot(state), size = bounds(world.tick)
    for (const [i, self] of world.players.entries()) {
      const mode = roster[i]!.mode
      if (mode === 'still' || self.dead) continue
      assert.ok(mode !== 'sparring')
      const level = profiles[mode]
      const foe = world.players.find(p => p !== self && !p.dead)!
      const target = forecast(foe, level.horizon, world)
      const stand = self.blade.phase === 'down' ? nearestStand(self.blade.pos, size, row.map) : foe.pos
      for (const side of sides) {
        const goal = makeRoute(true)(self.pos, stand, zero(), world.tick, side, row.map)
        expect(crossesVoid(self.pos, goal, size, row.map)).toBe(false)
        const res = chooseWalk({ world, self, move: zero(), level, target, threats: [target], goal,
          distance: 0, side, dodge: true, checkSegments: true })
        assert.ok(length(res.move) > 0)
        assert.ok(stoppable(self, res.move, world))
        expect(res.path).toHaveLength(level.horizon + 1)
        checked.push([self.id, side])
      }
    }
    expect(checked).toEqual([...survivors[key(row)]!].flatMap(id => [[id, -1], [id, 1]]))
  })
}
