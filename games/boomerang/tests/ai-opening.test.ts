import { expect, it } from 'vitest'
import { levels, profiles } from '../ai/profiles.ts'
import { firstObservation } from '../ai/tactics.ts'
import { createBot, createState, mapIds, player, settings, step, view, type Bot, type Mode } from '../index.ts'
import { length } from '../core/geometry.ts'
import { candidate, variants, type Variant } from './ai-opening-bot.ts'

const names = Object.keys(variants) as Variant[]
const seed = 702

// 每組有自己的初始局和策略記憶。分開列案，讓逾時或逐刻差異能直接定位至席數與檔位。
const controls: Mode[] = ['hard', 'master', 'still', 'fixed', 'sparring']
for (const seats of [2, 4] as const) for (const mode of seats === 2 ? levels : controls) {
  it('開場候選的雙人輸入、四人高檔和對照腳本逐刻與原版一致 · '+seats+' 席 '+mode, () => {
    const bot = createBot(seed, mode)
    const agents = names.map(name => candidate(seed, mode, name))
    let s = createState(73, 'duel', 'C150', 'kiln-1', seats)
    while (s.tick < 150 && !s.result) {
      const input = bot(view(s, 'A'))
      for (const agent of agents) expect(agent(view(s, 'A'))).toEqual(input)
      s = step(s, { A: input }).state
    }
  })
}

function frozen(value: object) {
  for (const part of Object.values(value)) if (part && typeof part === 'object') frozen(part)
  Object.freeze(value)
}

for (const mode of ['easy', 'normal'] as const) {
  it(mode + ' 只在視野和延遲容許時調整走位，首次出招與後續決策完全交還原策略', () => {
    const level = profiles[mode], earliest = firstObservation(seed, level) + level.delay
    const snapshots: Bot[] = names.map(name => candidate(seed, mode, name))
    const permuted = names.map(name => candidate(seed, mode, name))
    const bot = createBot(seed, mode)
    const s = createState(127, 'duel', 'C150', 'harbor-1', 4)
    let fired = false
    for (s.tick = 0; s.tick < 150; s.tick++) {
      if (s.tick === 35) {
        const p = player(s, 'A'), q = player(s, 'C')
        q.pos = q.blade.pos = { x: p.pos.x, y: p.pos.y + 1 }
      }
      const sight = view(s, 'A'), other = view(s, 'A')
      const b = player(other.world, 'B'), c = player(other.world, 'C')
      b.id = 'C'
      c.id = 'B'
      other.world.players.reverse()
      frozen(sight)
      const reference = bot(sight)
      if (reference.action) fired = true
      for (const [i, agent] of snapshots.entries()) {
        const input = agent(sight)
        expect(permuted[i]!(other)).toEqual(input)
        expect(input.action).toEqual(reference.action)
        if (s.tick < earliest || fired) expect(input).toEqual(reference)
        if (input.move) expect(length(input.move)).toBeLessThanOrEqual(1 + 1e-9)
      }
    }
    expect(fired).toBe(true)
  })
}

it('各圖往場內移動只依公開相對位置選側，兩側出生都朝場心', () => {
  for (const map of mapIds) {
    const s = createState(123, 'duel', 'C150', map, 4)
    for (const p of s.players) {
      s.tick = 0
      const bot = candidate(seed, 'normal', 'lane')
      while (s.tick < profiles.normal.delay) {
        bot(view(s, p.id))
        s.tick++
      }
      const input = bot(view(s, p.id))
      expect(input.move!.x * p.pos.x).toBeLessThan(0)
    }
  }
})

it('變更公開敵速後，轉向要等下一次觀察與原有延遲，不讀剛送出的對手動作', () => {
  const steady = candidate(seed, 'normal', 'curveNormal')
  const rushing = candidate(seed, 'normal', 'curveNormal')
  const { interval, delay } = profiles.normal
  const s = createState(11, 'duel', 'C150', 'harbor-1', 4)
  const c = player(s, 'C')
  c.pos = c.blade.pos = { x: -6.5, y: 2.8 }
  for (s.tick = 0; s.tick <= interval + delay; s.tick++) {
    const a = steady(view(s, 'A'))
    const changed = view(s, 'A')
    if (s.tick) player(changed.world, 'C').vel.y = -4
    const b = rushing(changed)
    if (s.tick < interval + delay) expect(b).toEqual(a)
    else {
      expect(a.move!.y).toBeCloseTo(0)
      expect(b.move!.y).toBeLessThan(0)
      expect(length(b.move!)).toBeCloseTo(profiles.normal.pace)
    }
  }
})

it('長時間沒有接觸也會解除初次路線，不再覆蓋原策略的移動', () => {
  const s = createState(11, 'duel', 'C150', 'harbor-1', 4)
  const limit = 2 * (settings.windup + settings.outgoing + settings.hover)
  for (const mode of ['easy', 'normal'] as const) {
    const bot = createBot(seed, mode), other = candidate(seed, mode, 'bank')
    const end = firstObservation(seed, profiles[mode]) + limit
    let changed = false
    for (s.tick = 0; s.tick < end + 45; s.tick++) {
      const a = bot(view(s, 'A')), b = other(view(s, 'A'))
      if (s.tick < end) changed ||= a.move?.x !== b.move?.x
      else expect(b).toEqual(a)
    }
    expect(changed).toBe(true)
  }
})
