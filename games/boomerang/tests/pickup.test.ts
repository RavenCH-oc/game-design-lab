import { expect, it } from 'vitest'
import { createBot, createState, normalizeFrame, player, recordReplay, replay, step, view,
  type Input, type Seat, type Vec } from '../index.ts'
import { dist } from '../core/geometry.ts'

const right = { x: 1, y: 0 }
function dropped(pos: Vec, blade: Vec, id: Seat = 'A') {
  const s = createState(43)
  const p = player(s, id)
  p.pos = pos
  Object.assign(p.blade, { phase: 'down', pos: blade })
  return s
}
function check(s: ReturnType<typeof createState>, id: Seat, input: Input, pickup: boolean) {
  const next = step(s, { [id]: input })
  expect(next.state.result).toBeNull()
  expect(next.events.filter(e => e.type === 'pickup')).toEqual(pickup ? [{ type: 'pickup', id }] : [])
  expect(player(next.state, id).blade.phase).toBe(pickup ? 'held' : 'down')
  return next
}

it.each(['A', 'B'] as const)('%s 席只拾自己的鏢，0.85 含等號', id => {
  for (const d of [0.849, 0.850, 0.851]) {
    const s = dropped({ x: 0, y: 0 }, { x: d, y: 0 }, id)
    player(s, id === 'A' ? 'B' : 'A').pos = { x: d, y: 0 }
    s.players.reverse()
    check(s, id, {}, d <= 0.85)
  }
})

it('縮圈後仍按 0.64 判岸，坑和圈外均可隔空拾取，略超或坑心先彈回', () => {
  for (const sign of [-1, 1]) {
    for (const edge of [false, true]) {
      const x = edge ? 7.5 : 1.05, dir = edge ? 1 : -1, y = edge ? 1 : 3
      for (const d of [0.64, 0.64001]) {
        const s = dropped({ x: sign * (x - dir * 0.21), y }, { x: sign * (x + dir * d), y })
        s.tick = 1199
        const n = check(s, 'A', { move: { x: sign * dir, y: 0 } }, d === 0.64)
        expect(n.state.players[0].pos.x).toBeCloseTo(sign * (x - dir * 0.2))
        expect(n.events.map(e => e.type)).toEqual(['shrink', d === 0.64 ? 'pickup' : 'shore'])
        if (d > 0.64) {
          expect(n.state.players[0].blade.pos).toEqual({ x: sign * x, y })
          check(n.state, 'A', {}, true)
        }
      }
    }
  }
  const s = dropped({ x: -1.25, y: 3 }, { x: 0, y: 3 })
  s.tick = 1199
  expect(check(s, 'A', {}, false).state.players[0].blade.pos).toEqual({ x: -1.05, y: 3 })
})

it('柱面同側沿柱滑行可拾，實柱截斷連線不可拾', () => {
  const s = dropped({ x: 2.14, y: 0 }, { x: 2.37, y: 0.8 })
  const move = { x: 0.6, y: 0.8 }
  const p = check(s, 'A', { move }, true).state.players[0]
  expect(p.pos.y).toBeGreaterThan(0)
  expect(dist(p.pos, { x: 3.45, y: 0 })).toBeGreaterThanOrEqual(1.31)
  // 正常半徑使兩個合法中心在此距離內無法跨柱。以合成的短弦獨立測試遮斷防線。
  const blocked = dropped({ x: 2.55, y: -0.4 }, { x: 2.55, y: 0.4 })
  check(blocked, 'A', {}, false)
})

it('陪練與衝刺途中共用拾取距離，飛行回程仍按原接觸半徑', () => {
  const s = dropped({ x: 0, y: 0 }, { x: 0.8, y: 0 }, 'B')
  check(s, 'B', createBot(43)(view(s, 'B')), true)
  const dash = dropped({ x: 0, y: 0 }, { x: 1.07, y: 0 })
  expect(check(dash, 'A', { action: { kind: 'dash', dir: right } }, true).state.players[0].dash).not.toBeNull()
  s.players[1].blade.phase = 'back'
  const n = step(s)
  expect(n.state.players[1].blade.phase).toBe('back')
  expect(n.events).toEqual([])
})

it('新局預設急停，指定檔位照錄。同一撞柱步行序列舊版第 50 刻、新版第 48 刻拾回', () => {
  expect(createState(43)).toMatchObject({ version: 'island-3', brake: 'C150' })
  const frames = Array.from({ length: 50 }, (_, i) => normalizeFrame({
    A: !i ? { action: { kind: 'throw', dir: right } } : i >= 30 ? { move: right } : {},
  }))
  for (const brake of ['A48', 'B90', 'C150'] as const) {
    for (const version of ['island-1', 'island-2', 'island-3'] as const) {
      const base = { seed: 43, start: 'duel' as const, frames }
      const record = version === 'island-1' ? { ...base, version } : { ...base, version, brake }
      const { state, events } = replay(record)
      expect(state.brake).toBe(version === 'island-1' ? 'A48' : brake)
      expect(state.result).toBeNull()
      expect(events.findIndex(list => list.some(e => e.type === 'pickup')) + 1).toBe(version === 'island-3' ? 48 : 50)
      expect(recordReplay(state, frames)).toEqual(record)
    }
  }
})
