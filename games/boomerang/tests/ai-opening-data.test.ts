import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { arenaVersion, mapIds, type Replay } from '../index.ts'
import { inspectCorners } from './ai-opening-corners.ts'
import { assess, details, openGroup } from './ai-opening-report.ts'
import { rebuild } from './ai-opening-replay.ts'
import type { Row } from './ai-opening.ts'

const batches = ['screen', 'refine', 'verify', 'holdout', 'legacy-still', 'legacy-mobile']

for (const name of batches) {
  it(name + ' 同圖同種子、四席等量，逐局與分組資料相符', () => {
    const { rows, info } = openGroup(name)
    const { start, count, plans } = info.plan
    expect(info.version).toBe(arenaVersion)
    expect(info.maps).toEqual(mapIds)
    expect(rows.length).toBe(4 * count * mapIds.length * info.tables.length)
    const identities = new Set<string>()
    for (const r of rows) {
      assert.ok(r.serial >= start && r.serial < start + count)
      assert.ok(Object.hasOwn(plans, r.label))
      assert.equal(r.early, Number(r.out > 0 && r.out <= 120))
      assert.equal(r.silent, Number(r.out > 0 && !r.attack))
      assert.equal(r.survival, r.out || r.ticks)
      assert.ok(r.first >= 1 && r.first <= r.ticks)
      assert.ok(r.attack <= r.survival && r.survival <= r.ticks)
      assert.ok(!r.response || r.incoming && r.response > r.incoming && r.response <= r.incoming + 45)
      identities.add([r.serial, r.map, r.mode, r.role, r.seat, r.label].join(':'))
    }
    expect(identities.size).toBe(rows.length)
    for (const t of info.tables) {
      const reports = details(rows, t.group, t.label)
      const [total] = reports
      expect(total).toMatchObject({ n: t.n, early: t.early, silent: t.silent, life: t.median, saved: t.saved,
        lost: t.lost, counter: t.counter, response: t.response, win: t.win, draw: t.draw })
      for (const m of t.maps) {
        expect(reports.find(r => r.by === m.map)).toMatchObject({ n: 4 * count, early: m.early, life: m.median })
      }
      const bySeat = ['A', 'B', 'C', 'D'].map(seat => reports.find(r => r.by === seat)!)
      expect(bySeat.every(r => r.n === count * mapIds.length)).toBe(true)
      expect(bySeat.map(r => r.early).join('|')).toBe(t.side)
      expect(reports.length).toBe(1 + mapIds.length + 4 + count)
    }
    expect(info.costs.every(c => c.total.n > c.decisions.n && c.decisions.n > 0)).toBe(true)
  })
}

it('不因均值改善就忽略同檔全滅、攻擊中斷或分圖早退', () => {
  const { info } = openGroup('refine')
  expect(assess(info, 'normal', 'bank').fails).toContain('全滅')
  expect(assess(info, 'easy', 'cross').fails).toContain('空檔')
  expect(assess(info, 'normal', 'fan').risk).toEqual(['aurora-1'])
})

it('開封後重建六個超時空檔，保留折線穿坑及逐刻煞停否決的診斷', () => {
  const samples = inspectCorners()
  expect(samples).toHaveLength(16)
  expect(samples.every(s => s.cutsHole && (s.still || !s.accepted && s.unsafe > 0))).toBe(true)
  const normal = samples.filter(s => s.mode === 'normal')
  expect(normal.filter(s => s.still)).toHaveLength(8)
  expect(normal.filter(s => !s.accepted && s.unsafe === 6)).toHaveLength(4)
})

it('重建兩個拖到縮圈的反例，核對最長空檔與終局', () => {
  for (const [name, label, serial, seat, gap] of [
    ['screen', 'lane', 121006, 'D', 2135],
    ['verify', 'spread', 141004, 'C', 1634],
  ] as const) {
    const { rows, info } = openGroup(name)
    const row = rows.find(r => r.map === 'kiln-1' && r.label === label && r.serial === serial &&
      r.seat === seat && r.wait === gap)!
    expect(rebuild(row, info).frames.length).toBe(row.ticks)
  }
})

type SavedMatch = { row: Row, record: Replay }
type SavedPair = { control: SavedMatch, proposal: SavedMatch }
const read = (file: string) => readFileSync(new URL('../trials/' + file, import.meta.url))

it('首個改善、退步與仍早退的回放都依事前次序選取，輸入可逐刻重建', () => {
  const { rows, info } = openGroup('holdout')
  const archive = JSON.parse(gunzipSync(read('ai/opening/data/holdout-cases.json.gz')).toString()) as Record<string, SavedPair>
  const expected = new Map<string, [Row, Row]>()
  for (let i = 0; i < rows.length; i += 2) {
    const a = rows[i]!, b = rows[i + 1]!
    const type = b.role === 'still' && b.early ? 'still-early' :
      b.role === 'sparring' && a.early !== b.early ? (a.early ? 'saved' : 'lost') : ''
    const name = b.mode + '-' + type
    if (type && !expected.has(name)) expected.set(name, [a, b])
  }
  expect(Object.keys(archive)).toEqual([...expected.keys()])
  for (const [key, [a, b]] of expected) {
    const { control, proposal } = archive[key]!
    for (const [row, match] of [[a, control], [b, proposal]] as const) {
      assert.deepEqual(match.row, row)
      assert.equal(JSON.stringify(rebuild(row, info)), JSON.stringify(match.record))
    }
  }
  const mixed = rows.find(r => r.role === 'mixed' && r.label === 'proposal')!
  expect(rebuild(mixed, info).frames.length).toBe(mixed.ticks)
})

it('舊靜止與可動席位的對照都逐局對上原研究，避免更換策略種子', () => {
  const still = openGroup('legacy-still').rows.filter(r => r.label === 'base')
  const previous = gunzipSync(read('ai/data/pressure-confirm.csv.gz')).toString().trim().split(/\r?\n/)
    .filter(line => /^(easy|normal),watch,/.test(line))
    .map(line => line.split(',').filter((_, i) => i !== 6).join(','))
  assert.equal(previous.length, 240)
  const watch = still.map(r => [r.mode, 'watch', r.map, r.serial, r.seat, r.first, r.out, r.ticks, r.falls,
    r.winner === 'draw' ? 'D' : r.winner === r.seat ? 'W' : 'L', r.reason, r.illegal].join(','))
  assert.deepEqual(watch.sort(), previous.sort())
  const mobile = openGroup('legacy-mobile').rows.filter(r => r.label === 'base')
  const opener = read('maps/opener.csv').toString().trim().split(/\r?\n/).filter(s => /,(easy|normal),/.test(s))
  assert.equal(opener.length, 480)
  const reported = mobile.map(r => [r.map, r.mode, r.serial, r.turn, r.seat, r.strategies, r.ticks, r.attack,
    r.out, r.survival, r.cause, r.parries, r.pushes, r.winner, r.reason].join(','))
  assert.deepEqual(reported.sort(), opener.sort())
})
