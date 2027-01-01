// 唯讀核對各條件與分圖、分席成對結果。時間保留原始測量，不能用來重設搜尋量。
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { getMap, mapIds } from '../index.ts'
import { match, plans, type Batch, type EscapeRow, type Label } from './ai-escape-study.ts'

type Cost = { label: string, all: { n: number, us: number }, active: { n: number, us: number } }
type Tier = EscapeRow['mode']
type Role = EscapeRow['role']
const root = new URL('../trials/ai/escape/data/', import.meta.url)
export function loadTrials(batch: Batch) {
  assert.ok(Object.hasOwn(plans, batch))
  const get = (ext: string) => gunzipSync(readFileSync(new URL(batch + ext, root))).toString()
  const [header, ...lines] = get('.csv.gz').trim().split('\n')
  const fields = header!.split(',')
  const rows = lines.map(line => {
    const values = line.split(',')
    assert.equal(values.length, fields.length)
    return Object.fromEntries(values.map((v, i) => [fields[i]!, Number.isFinite(+v) ? +v : v])) as EscapeRow
  })
  const info = JSON.parse(get('.json.gz')) as {
    meta: { batch: Batch, plan: typeof plans[Batch], games: number }, costs: Cost[], seconds: number, node: string,
  }
  assert.deepEqual(info.meta.plan, plans[batch])
  assert.equal(info.meta.games, rows.length)
  assert.equal(info.meta.batch, batch)
  return { rows, ...info }
}

const quantile = (values: number[], p = 0.5) => values.sort((a, b) => a - b)[Math.ceil(p * values.length) - 1]!
export function summary(rows: EscapeRow[]) {
  assert.ok(rows.length)
  const n = rows.length, sample = rows[0]!
  const count = (fn: (r: EscapeRow) => unknown) => rows.filter(fn).length
  const freq = new Map<string, number>()
  for (const row of rows) freq.set(row.style, (freq.get(row.style) ?? 0) + 1)
  const [style, common] = [...freq.entries()].sort((a, b) => b[1] - a[1])[0]!
  const seats = ['A', 'B', 'C', 'D']
  const bySeat = seats.map(s => count(r => r.early && r.seat === s))
  const win = count(r => r.seat === r.winner), draw = count(r => r.winner === 'draw')
  return {
    mode: sample.mode, role: sample.role, label: sample.label, n, changed: count(r => r.different),
    early: count(r => r.early), silent: count(r => r.silent), seat: bySeat.join('/'),
    spread: 4 * (Math.max(...bySeat) - Math.min(...bySeat)),
    p10: quantile(rows.map(r => r.survival), 0.1), life: quantile(rows.map(r => r.survival)),
    counter: count(r => r.parries || r.pushes), response: count(r => r.response), win, draw, lose: n - win - draw,
    all: count(r => r.participants === 4), fall: count(r => r.falls), time: count(r => r.reason === 'time'),
    first: quantile(rows.map(r => r.first)), ticks: quantile(rows.map(r => r.ticks)),
    lengths: new Set(rows.map(r => r.ticks)).size, patterns: freq.size, style, common,
    gap95: quantile(rows.map(r => r.wait), 0.95), max: quantile(rows.map(r => r.wait), 1),
    slow: count(r => r.wait > 420), frozen: quantile(rows.map(r => r.still), 1),
    wrong: count(r => r.illegal || r.mismatch),
  }
}

function compare(a: EscapeRow[], b: EscapeRow[]) {
  assert.ok(a.length && a.length === b.length)
  let saved = 0, lost = 0
  for (const [i, r] of a.entries()) {
    const q = b[i]!
    for (const key of ['mode', 'role', 'map', 'serial', 'turn', 'seat', 'strategies'] as const) assert.equal(r[key], q[key])
    if (r.early > q.early) saved++
    if (r.early < q.early) lost++
  }
  return { saved, lost }
}
export function tables(rows: EscapeRow[]) {
  const groups = new Map<string, EscapeRow[]>()
  for (const r of rows) {
    const key = [r.mode, r.role, r.label].join('/')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(r)
    if (!getMap(r.map).holes.length) assert.equal(r.different, 0)
  }
  return [...groups.values()].map(sample => {
    const first = sample[0]!
    const base = groups.get(first.mode + '/' + first.role + '/base')!
    const maps = mapIds.map(map => {
      const selected = sample.filter(r => r.map === map)
      return { map, ...summary(selected), ...compare(base.filter(r => r.map === map), selected) }
    })
    return { ...summary(sample), ...compare(base, sample), maps }
  })
}

export function bySeat(rows: EscapeRow[], mode: Tier, role: Role, label: Label) {
  return ['A', 'B', 'C', 'D'].map(seat => {
    const seats = rows.filter(r => r.mode === mode && r.role === role && r.seat === seat)
    const current = seats.filter(r => r.label === label)
    const { n, early, silent, life, counter, response, win, draw, all, gap95, max } = summary(current)
    return { seat, n, early, silent, life, counter, response, win, draw, all, gap95, max,
      ...compare(seats.filter(r => r.label === 'base'), current) }
  })
}

// 以序號分開看成對變化。每個序號的五圖與四次輪位合在一起。
export function bySeries(rows: EscapeRow[], mode: Tier, role: Role, label: Label) {
  const subset = rows.filter(r => r.mode === mode && r.role === role)
  const result = { improved: 0, tied: 0, worse: 0 }
  for (const serial of new Set(subset.map(r => r.serial))) {
    const matches = subset.filter(r => r.serial === serial)
    const { saved, lost } = compare(matches.filter(r => r.label === 'base'), matches.filter(r => r.label === label))
    if (saved > lost) result.improved++
    else if (saved < lost) result.worse++
    else result.tied++
  }
  return result
}

export function reconstruct(row: EscapeRow) {
  const { map, mode, role, serial, turn, label, different } = row
  const game = match({ map, mode, role, serial, turn }, label)
  assert.deepEqual({ ...game.row, different }, row)
  return game.record
}

export function evaluate(items: ReturnType<typeof tables>, costs: Cost[], label: Label) {
  const warnings: string[] = []
  const compare = (mode: Tier, role: Role, key: Label) => items.find(t => t.mode === mode && t.role === role && t.label === key)!
  const opening = label === 'both' || label === 'opening'
  for (const t of items.filter(t => t.label === label)) {
    const { mode, role, n } = t
    const before = compare(mode, role, 'base')
    const flag = (reason: string) => warnings.push(mode + '/' + role + '/' + reason)
    if (t.max > 420 || t.gap95 > 240 || t.time) flag('空檔')
    if (t.wrong) flag('回放或動作')
    if (role === 'same') {
      if ((before.all - t.all) * 10 > n) flag('四席皆出手')
      if ((t.draw - before.draw) * 20 > n) flag('全滅')
      if (t.lengths * 10 < before.lengths * 7 || (t.common - before.common) * 100 > n * 15) flag('多樣性')
    }
    if (role === 'still' && mode === 'easy' && t.maps.some(m => m.life < 168)) flag('靜止存活')
    if (role === 'sparring' && label === 'route') {
      if ((t.early - before.early) * 20 > n || (before.counter - t.counter) * 20 > n) flag('早退或反制')
    }
    if (mode !== 'normal' || !opening) continue
    if (role === 'still' && t.maps.some(m => m.life < 126 || m.early * 4 > m.n)) flag('靜止壓力')
    if (role === 'sparring') {
      if (t.maps.some(m => m.early * 4 > m.n || m.silent * 10 > m.n)) flag('分圖早退')
      if ((before.early - t.early) * 100 < n * 8 && !(before.early * 4 <= n && t.early <= before.early)) flag('整體早退')
      if ((t.spread - before.spread) * 10 > n) flag('席差')
      const a = t.counter - before.counter, b = t.response - before.response
      if (Math.max(a, b) < 0 || Math.min(a, b) * 10 < -n) flag('反制')
    }
  }
  for (const t of costs) if (t.label.startsWith(label + '/') && t.active.us > 2000) warnings.push(t.label + '/決策')
  return warnings
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [batch, mode, role, map, serial, seat] = process.argv.slice(2)
  assert.ok(batch === 'explore' || batch === 'holdout')
  const { rows, costs, seconds } = loadTrials(batch)
  const items = tables(rows)
  console.log({ batch, games: rows.length, seconds })
  for (const label of ['base', 'route', 'opening', 'both'] as const) console.log(label, evaluate(items, costs, label))
  if (mode && role && map && serial && seat) {
    const selected = rows.filter(r => r.mode === mode && r.role === role && r.map === map &&
      String(r.serial) === serial && r.seat === seat)
    assert.ok(selected.length, '請指定已保存的難度、陣容、地圖、序號與焦點席')
    const dir = new URL('../dist/', root)
    mkdirSync(dir, { recursive: true })
    for (const r of selected) {
      const record = reconstruct(r)
      const name = [batch, r.mode, r.role, r.map, r.serial, r.seat, r.label].join('-') + '.json'
      writeFileSync(new URL(name, dir), JSON.stringify(record) + '\n')
      console.log(name, { out: r.out, cause: r.cause, winner: r.winner, wait: r.wait, ticks: r.ticks })
    }
  } else if (mode && role) {
    const selected = items.filter(t => t.mode === mode && t.role === role)
    assert.ok(selected.length, '請指定難度與陣容')
    for (const { maps, ...total } of selected) {
      console.log(total)
      console.table(maps.map(({ map, early, silent, life, counter, response, win, draw, all, gap95, max }) =>
        ({ map, early, silent, life, counter, response, win, draw, all, gap95, max })))
      console.table(bySeat(rows, total.mode, total.role, total.label))
      console.log(bySeries(rows, total.mode, total.role, total.label))
    }
  } else {
    console.table(items.map(({ mode, role, label, changed, early, silent, life, counter, response, all, draw, gap95, max, slow }) =>
      ({ mode, role, label, changed, early, silent, life, counter, response, all, draw, gap95, max, slow })))
    console.table(costs.map(t => ({ label: t.label, calls: t.all.us, plans: t.active.us })))
  }
}
