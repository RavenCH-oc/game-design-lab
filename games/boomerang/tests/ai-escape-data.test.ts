import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { getMap, replay, type Replay } from '../index.ts'
import { bySeat, bySeries, loadTrials, reconstruct, tables } from './ai-escape-report.ts'
import { plans, type Batch, type EscapeRow } from './ai-escape-study.ts'

function json<T>(name: string): T {
  const source = new URL('../trials/ai/escape/data/' + name + '.json.gz', import.meta.url)
  return JSON.parse(gunzipSync(readFileSync(source)).toString())
}

it('對既有 30 個長停各跑四組，保留單項失敗與成對回放', () => {
  const { rows } = json<{ rows: { route: string, wait: number, illegal: number, mismatch: number }[] }>('diagnosis')
  expect(rows.length).toBe(120)
  const choices = ['base', 'segment', 'corner', 'route']
  expect(choices.map(key => rows.filter(r => r.route === key && r.wait <= 420).length)).toEqual([0, 14, 30, 30])
  expect(rows.every(r => !r.illegal && !r.mismatch)).toBe(true)
  type Case = { summary: { ticks: number, reason: string, wait: number }, record: Replay }
  const cases = json<Record<string, { before: Case, after: Case }>>('diagnosis-cases')
  expect(Object.keys(cases).sort()).toEqual(['mixed', 'same'])
  for (const { before, after } of Object.values(cases)) {
    assert.ok(before.summary.wait > 420 && after.summary.wait <= 420)
    for (const { summary, record } of [before, after]) {
      const { state } = replay(record)
      assert.equal(state.tick, summary.ticks)
      assert.equal(state.result?.reason, summary.reason)
    }
  }
})

const batches: Batch[] = ['explore', 'holdout']
for (const batch of batches) {
  it(batch + ' 全圖、每序號、換席與成對條件完整，並可重建四種輸入', () => {
    const { rows, costs } = loadTrials(batch), plan = plans[batch]
    const seen = new Set<string>()
    for (const r of rows) {
      assert.ok(r.serial >= plan.start && r.serial < plan.start + plan.count)
      assert.equal('ABCD'[r.turn], r.seat)
      assert.equal(r.early, Number(r.out > 0 && r.out <= 120))
      assert.equal(r.silent, Number(r.out > 0 && !r.attack))
      assert.equal(r.survival, r.out || r.ticks)
      assert.equal(r.style.split('|').filter(s => s !== '-').length, r.participants)
      assert.equal(r.illegal + r.mismatch, 0)
      if (!getMap(r.map).holes.length) assert.equal(r.different, 0)
      seen.add([r.serial, r.map, r.mode, r.role, r.seat, r.label].join('/'))
    }
    const all = tables(rows)
    expect(all.length).toBe(34)
    expect(seen.size).toBe(rows.length)
    expect(rows.length).toBe(plan.count * 34 * 5 * 4)
    expect(all.every(t => t.maps.length === 5 && t.maps.every(m => m.n === 4 * plan.count))).toBe(true)
    expect(costs.length).toBe(16)
    for (const t of costs) assert.ok(t.active.n > 0 && t.active.n < t.all.n)
    for (const label of ['base', 'route', 'opening', 'both'] as const) {
      const row = rows.find(r => r.role === 'mixed' && r.map === 'island-3' && r.label === label)!
      reconstruct(row)
      const { improved, tied, worse } = bySeries(rows, row.mode, row.role, label)
      expect(improved + tied + worse).toBe(plan.count)
      expect(bySeat(rows, row.mode, row.role, label).every(s => s.n === 5 * plan.count)).toBe(true)
    }
  })
}

it('保留組按照首個好轉、退步和長停的順序保存，成對重建逐刻輸入', () => {
  const { rows } = loadTrials('holdout')
  type Game = { row: EscapeRow, record: Replay }
  const cases = json<Record<string, { before: Game, after: Game }>>('holdout-cases')
  const expected = new Map<string, [EscapeRow, EscapeRow]>()
  for (const [i, r] of rows.entries()) {
    if ((r.label === 'route' || r.label === 'both') && r.wait > 420) {
      const name = 'long-' + r.label
      if (!expected.has(name)) expected.set(name, [rows[i - 1]!, r])
    }
    if (r.label === 'both' && r.role === 'sparring') {
      const original = rows[i - 3]!
      const name = original.early ? 'saved' : 'lost'
      if (original.early !== r.early && !expected.has(name)) expected.set(name, [original, r])
    }
  }
  expect(Object.keys(cases)).toEqual([...expected.keys()])
  for (const [key, [a, b]] of expected) {
    const pair = cases[key]!
    for (const [row, match] of [[a, pair.before], [b, pair.after]] as const) {
      assert.deepEqual(row, match.row)
      assert.ok(JSON.stringify(reconstruct(row)) === JSON.stringify(match.record))
    }
  }
})
