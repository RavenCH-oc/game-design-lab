import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync, gzipSync } from 'node:zlib'
import { createState } from '../index.ts'
import { dist } from '../core/geometry.ts'
import { simulate, verify } from './maps-roster.ts'
import { experiment, navigation, type Route } from './ai-escape-bot.ts'
import { openGroup } from './ai-opening-report.ts'
import { seatsFor } from './ai-opening-replay.ts'
import type { OpeningInfo, Row } from './ai-opening.ts'

const routes = Object.keys(navigation) as Route[]
const groups = ['screen', 'refine', 'verify', 'holdout']
function run(row: Row, info: OpeningInfo, route: Route) {
  const initial = createState(row.seed, 'duel', 'C150', row.map, 4)
  const lineup = info.plan.plans[row.label]!, entries = seatsFor(row)
  let quiet = 0, wait = 0, frozen = 0, still = 0, illegal = 0, attacks = 0, falls = 0
  let before = initial.players.map(p => p.pos)
  const game = simulate(initial, entries, (s, events) => {
    if (s.tick) {
      frozen = s.players.some((p, i) => dist(before[i]!, p.pos) > 0.001) ? 0 : frozen + 1
      still = Math.max(still, frozen)
    }
    before = s.players.map(p => p.pos)
    quiet++
    for (const e of events) {
      if (e.type === 'action' && e.kind !== 'recall' && e.kind !== 'dash') { quiet = 0; attacks++ }
      if (e.type === 'recallRejected') illegal++
      if (e.type === 'death' && e.cause === 'fall') falls++
    }
    wait = Math.max(wait, quiet)
  }, (seed, mode) => experiment(seed, mode, route, mode === 'normal' || mode === 'easy' ? lineup[mode] : 'base'))
  if (game.state.players.every((p, i) => dist(before[i]!, p.pos) <= 0.001)) still = Math.max(still, frozen + 1)
  const record = verify(game)
  assert.equal(illegal, 0)
  const winner = game.result.winner ?? 'draw', reason = game.result.reason, ticks = game.state.tick
  if (route === 'base') {
    assert.deepEqual([ticks, winner, reason, wait, still, attacks], [row.ticks, row.winner, row.reason, row.wait, row.stationary, row.strikes])
  }
  const summary = { group: info.key, map: row.map, serial: row.serial, seat: row.seat, mode: row.mode, role: row.role,
    label: row.label, route, ticks, winner, reason, wait, still, attacks, falls, illegal, mismatch: 0 }
  return { summary, record }
}

const rows: ReturnType<typeof run>['summary'][] = []
const examples: Record<string, unknown> = {}
for (const name of groups) {
  const { rows: archive, info } = openGroup(name)
  for (const row of archive.filter(r => r.wait > 420)) {
    const matches = routes.map(route => run(row, info, route))
    for (const m of matches) rows.push(m.summary)
    if (name === 'holdout' && (row.role === 'same' || row.role === 'mixed')) {
      const solved = matches.find(m => m.summary.route === 'route' && m.summary.wait <= 420)
      if (solved) examples[row.role] ??= { before: matches[0], after: solved }
    }
  }
}
assert.equal(rows.length, 30 * routes.length)
const summaries = routes.map(route => {
  const all = rows.filter(r => r.route === route)
  const count = (fn: (r: typeof all[number]) => unknown) => all.filter(fn).length
  return { route, n: all.length, resolved: count(r => r.wait <= 420), latest: count(r => r.group === 'holdout' && r.wait <= 420),
    max: Math.max(...all.map(r => r.wait)), time: count(r => r.reason === 'time'), falls: count(r => r.falls) }
})
const root = new URL('../trials/ai/escape/', import.meta.url)
const out = new URL(process.argv.includes('--write') ? 'data/' : 'dist/', root)
mkdirSync(out, { recursive: true })
function save(file: string, value: unknown) {
  const text = JSON.stringify(value) + '\n'
  if (process.argv.includes('--check')) {
    assert.ok(gunzipSync(readFileSync(new URL('data/' + file, root))).toString() === text, file + ' 不一致')
  }
  writeFileSync(new URL(file, out), gzipSync(text, { level: 9 }))
}
assert.ok(!process.argv.includes('--write') || !process.argv.includes('--check'))
save('diagnosis.json.gz', { navigation, summaries, rows })
save('diagnosis-cases.json.gz', examples)
console.table(summaries)
console.table(rows.filter(r => r.route !== 'base' && r.wait > 420).map(r => ({
  group: r.group, label: r.label, seat: r.seat, role: r.role, serial: r.serial, route: r.route, wait: r.wait,
})))
