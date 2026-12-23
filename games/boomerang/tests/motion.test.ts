import { describe, expect, it } from 'vitest'
import { bounds, createState, player, preview, settings as c, step } from '../index.ts'
import type { State, Vec } from '../index.ts'
import { add, crossesVoid, dist, ground, landing, slide, sub, sweep, unit, wall } from '../core/geometry.ts'

const right = { x: 1, y: 0 }, size = bounds(0)
function dash(start: Vec, dir = right, tick = 0) {
  let s = createState(42)
  s.tick = tick
  player(s, 'A').pos = start
  player(s, 'B').pos = { x: -2, y: -1 }
  const prediction = preview(start, dir, tick)
  for (let i = 0; i < c.duration && !s.result; i++) {
    s = step(s, !i ? { A: { action: { kind: 'dash', dir } } } : {}).state
  }
  const p = player(s, 'A')
  expect(p.pos.x).toBeCloseTo(prediction.pos.x, 8)
  expect(p.pos.y).toBeCloseTo(prediction.pos.y, 8)
  expect(!!s.result).toBe(prediction.how === 'fall')
  return { p, s, prediction }
}

describe('衝刺落點', () => {
  it.each([0.29, 0.30, 0.31])('越界 %f，收回或墜落', d => {
    const { p, prediction } = dash({ x: 6 + d, y: 2 })
    expect(prediction.how).toBe(d <= 0.30 ? 'fix' : 'fall')
    expect(p.pos.x).toBeCloseTo(d <= 0.30 ? 9 : 9 + d)
  })
  it.each([0.29, 0.30, 0.31])('距對岸 %f，前補或墜落', d => {
    const { p, prediction } = dash({ x: 1.05 - d - c.dash, y: 3 })
    expect(prediction.how).toBe(d <= 0.30 ? 'fix' : 'fall')
    expect(p.pos.x).toBeCloseTo(d <= 0.30 ? 1.05 : 1.05 - d)
  })
  it('正常落地不改，斜角按路長判斷', () => {
    expect(dash({ x: -1.55, y: 3 }).p.pos.x).toBeCloseTo(1.45)
    const dir = unit({ x: 1, y: 1 })
    for (const d of [0.3, 0.31]) {
      const { prediction } = dash(add({ x: 9, y: 2 }, dir, d - c.dash), dir)
      expect(prediction.how).toBe(d === 0.3 ? 'fix' : 'fall')
    }
  })
  it('斜過坑角，兩岸等距優先原岸，差一點則取較近岸', () => {
    const dir = unit({ x: 1, y: 1 }), center = { x: 0.95, y: 2 }
    const old = { x: 0.85, y: 1.9 }
    const answer = landing([add(center, dir, -1), center], dir, size)
    expect(dist(answer.pos, old)).toBeLessThan(1e-8)
    const next = landing([old, add(center, dir, 0.01)], dir, size)
    expect(next.pos.x).toBeCloseTo(1.05)
    expect(crossesVoid({ x: 0.949999, y: 1.8 }, { x: 1.15, y: 2 }, size)).toBe(true)
  })
  it('極窄落腳區仍須可通行，不能穿牆或回已塌地', () => {
    const b = { x: 1.05001, y: 5 }
    const pos = { x: 0.82, y: 3 }
    expect(landing([pos], right, b).how).toBe('fix')
    expect(landing([pos], right, { x: 1.04, y: 5 }).how).toBe('fall')
    expect(landing([{ x: 8.99, y: 2 }, { x: 9.1, y: 2 }], right, bounds(1200)).how).toBe('fall')
    expect(dash({ x: 6.9, y: 2 }, right, 1196).s.result?.reason).toBe('collapse')
  })
  it('滑牆後位置與預覽相同，不能穿透圓柱', () => {
    const { prediction, p } = dash({ x: 1.6, y: 0.72 })
    expect(prediction.path.length).toBeGreaterThan(c.duration + 1)
    expect(p.pos.y).toBeGreaterThan(1)
    for (const pt of prediction.path) expect(dist(pt, c.pillars[1])).toBeGreaterThanOrEqual(c.radius + c.pillar - 1e-8)
    expect(wall({ x: -8, y: 0 }, { x: 16, y: 0 }).time).toBeLessThan(0.5)
    expect(slide({ x: -8, y: 0 }, { x: 16, y: 0 }).at(-1)!.x).toBeCloseTo(-4.76)
    expect(sweep({ x: -10, y: 0 }, { x: 20, y: 0 }, { x: 0, y: 0 }, 0.2)).toBeCloseTo(0.49)
  })
  it('擊退直接推落，衝刺救援不生效', () => {
    const s = createState(1)
    const [a, b] = s.players
    a.pos = { x: 6.2, y: 2 }; b.pos = { x: 7.1, y: 2 }
    a.blade.phase = 'down'
    const next = step(s, { A: { action: { kind: 'kick', dir: right } },
      B: { action: { kind: 'dash', dir: right } } })
    expect(next.state.result?.reason).toBe('kick')
    expect(next.state.players[1].dash).toBeNull()
  })
})

it('加減速、互推和貼牆分離', () => {
  let s: State = createState(0)
  for (let i = 0; i < 10; i++) s = step(s, { A: { move: { x: 0, y: 3 } } }).state
  expect(s.players[0].vel.y).toBe(5)
  for (let i = 0; i < 7; i++) s = step(s).state
  expect(s.players[0].vel.y).toBe(0)
  s.players[0].pos = { x: -4.76, y: 0 }
  s.players[1].pos = { x: -5.4, y: 0 }
  const [a, b] = step(s).state.players
  expect(ground(a.pos, size)).toBe(true)
  expect(sub(a.pos, b.pos).x).toBeCloseTo(2 * c.radius, 6)
})
