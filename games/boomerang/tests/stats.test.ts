import { expect, it } from 'vitest'
import { type Event, type Input, type Result } from '../index.ts'
import { touchDefaults } from '../ui/gesture.ts'
import { statistics, summary } from '../ui/stats.ts'

const setup = { ...touchDefaults, start: 'duel', mode: 'sparring', brake: 'B90' } as const
const run = { move: { x: 1, y: 0 } }
const finish: Event = { type: 'end', result: { reason: 'time', winner: null, deaths: [] } }
const fall: Event = { type: 'death', id: 'A', cause: 'fall', fallKind: 'walk' }
const latest = (s: ReturnType<typeof statistics>) => [...s.groups.values()].at(-1)!

it('只累加完局，平手、重開、清除和無樣本均有明確口徑', () => {
  const s = statistics()
  s.tick(setup, 1, {}, [{ type: 'launch', id: 'A' }])
  expect(s.groups.size).toBe(0)
  s.begin()
  s.tick(setup, 2700, {}, [finish])
  const row = latest(s)
  expect(Object.fromEntries(summary(row))).toMatchObject({
    '勝率': '0.0% (0/1)', '平均存活': '45.00 秒', '投擲命中': '樣本不足',
    '格擋成功': '樣本不足', '按下至送招': '樣本不足', '其中鬆手後 8 刻內': '樣本不足',
  })
  s.begin()
  const result: Result = { reason: 'out', winner: 'A', deaths: [{ id: 'B', cause: 'out' }] }
  s.tick(setup, 120, {}, [{ type: 'launch', id: 'A' }, { type: 'death', id: 'B', cause: 'out' }, { type: 'end', result }])
  expect(row.counts).toMatchObject({ games: 2, wins: 1, ticks: 2820, throws: 1, hits: 1 })
  s.reset(true)
  s.tick(setup, 180, {}, [finish])
  expect(s.groups.size).toBe(0)
  s.begin()
  s.tick(setup, 120, {}, [finish])
  expect(latest(s).counts.games).toBe(1)
  s.reset(false)
  expect(s.groups.size).toBe(0)
})

it('觸控、鍵鼠、混合、無輸入、操作選項、煞車和練習分開計算', () => {
  const s = statistics()
  for (const p of [setup, { ...setup, brake: 'A48' }, { ...setup, brake: 'C150' },
    { ...setup, sensitivity: 'high' }, { ...setup, dash: 'press' }, { ...setup, melee: 'drag' },
    { ...setup, start: 'throw' }, { ...setup, mode: 'fixed' }] as const) {
    for (let i = 0; i < 4; i++) {
      s.begin()
      if (i & 1) s.use('touch')
      if (i & 2) s.use('desktop')
      s.tick(p, 60, {}, [finish])
    }
  }
  expect(s.groups.size).toBe(32)
  expect([...s.groups.keys()].at(-1)).toContain('混合')
})

it('鬆手窗含首刻至第八刻，排除重新移動、衝刺、互推、受踢和塌陷', () => {
  const s = statistics()
  function play(tick: number, death: Event, input: Input = {}) {
    s.begin()
    s.tick(setup, 1, run, [])
    s.tick(setup, 2, {}, [])
    s.tick(setup, tick, input, [death, finish])
  }
  play(2, fall)
  play(9, fall)
  play(10, fall)
  play(3, fall, run)
  play(3, { type: 'death', id: 'A', cause: 'fall', fallKind: 'dash' })
  play(3, { type: 'death', id: 'A', cause: 'fall', fallKind: 'body' })
  play(3, { type: 'death', id: 'A', cause: 'kick' })
  play(3, { type: 'death', id: 'A', cause: 'collapse' })
  expect(latest(s).counts).toMatchObject({ games: 8, walk: 4, release: 2, dash: 1, body: 1, kick: 1, collapse: 1 })
})

it('招式分母、取消率、延遲及拒絕／中斷原因只統計玩家', () => {
  const s = statistics()
  s.submit('throw', 100)
  s.submit('throw', 200)
  s.gesture(true)
  s.gesture(false)
  s.rejected('occupied')
  s.tick(setup, 1, {}, [
    { type: 'launch', id: 'A' }, { type: 'wall', id: 'A' }, { type: 'launch', id: 'B' },
    { type: 'action', id: 'A', kind: 'slash' }, { type: 'parry', id: 'A' }, { type: 'parry', id: 'B' },
    { type: 'recallRejected', id: 'A', reason: 'moving' }, { type: 'action', id: 'A', kind: 'recall' },
    { type: 'interrupt', id: 'A', reason: 'body' }, { type: 'interrupt', id: 'B', reason: 'kick' }, finish,
  ])
  expect(Object.fromEntries(summary(latest(s)))).toMatchObject({
    '按下至送招': '150.0 ms (2 次)', '投擲延遲': '150.0 ms (2 次)', '手勢取消': '50.0% (1/2)',
    '撞柱': '100.0% (1/1)', '格擋成功': '100.0% (1/1)', '召回拒絕': '66.7% (2/3)',
    '召回中斷': '100.0% (1/1)', '拒絕 · 仍在移動': '1 次', '中斷 · 互推': '1 次',
  })
})
