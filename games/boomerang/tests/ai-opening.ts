import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync, gzipSync } from 'node:zlib'
import { levels, profiles } from '../ai/profiles.ts'
import { firstObservation } from '../ai/tactics.ts'
import { arenaVersion, createState, mapIds, type Event, type MapId, type Mode, type Seat } from '../index.ts'
import { dist } from '../core/geometry.ts'
import { roster, simulate, verify } from './maps-roster.ts'
import { candidate, variants, type Low, type Variant } from './ai-opening-bot.ts'

type Lineup = Record<Low, Variant>
type Role = 'still' | 'sparring' | 'same' | 'mixed'
type Group = { start: number, count: number, plans: Record<string, Lineup>, mixed?: boolean, legacy?: Role }
const uniform = (v: Variant): Lineup => ({ easy: v, normal: v })
const base = uniform('base')
const short: Lineup = { easy: 'space', normal: 'both' }
const fan: Lineup = { easy: 'fanEasy', normal: 'fanNormal' }
const proposal: Lineup = { easy: 'coverEasy', normal: 'curveNormal' }
const groups: Record<string, Group> = {
  screen: { start: 121001, count: 8, plans: { base, lane: uniform('lane'), space: uniform('space'), both: uniform('both') } },
  refine: { start: 131001, count: 12, plans: { base, short, cross: uniform('cross'), bank: uniform('bank'), fan } },
  verify: { start: 141001, count: 12, plans: {
    base, prior: { easy: 'bank', normal: 'fanNormal' },
    cover: { easy: 'coverEasy', normal: 'coverNormal' }, curve: { easy: 'curveEasy', normal: 'curveNormal' },
    hook: { easy: 'hookEasy', normal: 'hookNormal' }, spread: { easy: 'spreadEasy', normal: 'spreadNormal' },
  } },
  holdout: { start: 181001, count: 24, plans: { base, proposal }, mixed: true },
  'legacy-still': { start: 91001, count: 6, plans: { base, proposal }, legacy: 'still' },
  'legacy-mobile': { start: 99000, count: 12, plans: { base, proposal }, legacy: 'sparring' },
}
const key = process.argv[2]!
assert.ok(Object.hasOwn(groups, key), '組別限 ' + Object.keys(groups).join(' / '))
assert.ok(!process.argv.includes('--write') || !process.argv.includes('--check'))
const plan = groups[key]!
const folder = new URL('../trials/ai/opening/', import.meta.url)
const orders = [[1, 2, 3], [2, 1, 3], [1, 3, 2], [3, 2, 1], [2, 3, 1], [3, 1, 2]]
const levelsHere: Low[] = ['easy', 'normal']
const roles: Role[] = ['still', 'sparring', 'same']
const selections = Object.entries(plan.plans)

function sample(mode: Low, role: Role, serial: number, turn: number) {
  const modes: readonly Mode[] = role === 'mixed' ? levels :
    [role === 'same' ? mode : role, mode, mode, mode]
  if (plan.legacy === 'sparring') {
    const entries = roster(0x063a137d, modes, serial - plan.start, turn)
    return { entries, focus: entries.findIndex(e => e.mode === 'sparring'), seed: serial }
  }
  const order = plan.legacy === 'still' ? [0, 1, 2, 3] : [0, ...orders[(serial - plan.start) % orders.length]!]
  const entries = modes.map((_, p) => {
    const i = order[(p + 4 - turn) % 4]!
    return { mode: modes[i]!, strategy: (Math.imul(serial, 2654435761) + Math.imul(i + 1, 2246822519)) >>> 0 }
  })
  return { entries, focus: turn, seed: plan.legacy === 'still' ? 42 : serial }
}

// 計時在策略外；回放、視野拷貝及結算不計。用整數微秒直方圖避免保存大量逐刻時間。
function meter() {
  const histogram = new Map<number, number>()
  let n = 0
  function add(us: number) {
    const k = Math.ceil(us)
    histogram.set(k, 1 + (histogram.get(k) ?? 0))
    n++
  }
  function summary() {
    let acc = 0
    for (const [us, count] of [...histogram].sort(([a], [b]) => a - b)) {
      acc += count
      if (acc >= Math.ceil(n * 0.95)) return { n, us }
    }
    return { n, us: 0 }
  }
  return { add, summary }
}
const timers = new Map<string, { all: ReturnType<typeof meter>, active: ReturnType<typeof meter> }>()

function observe(mode: Low, role: Role, map: MapId, serial: number, turn: number, label: string, lineup: Lineup) {
  const { entries, focus, seed } = sample(mode, role, serial, turn)
  const initial = createState(seed, 'duel', 'C150', map, 4)
  const seat = initial.players[focus]!.id
  let first = 0, attack = 0, incoming = 0, response = 0, parries = 0, pushes = 0
  let out = 0, cause = 'alive', falls = 0, illegal = 0
  let quiet = 0, wait = 0, still = 0, stationary = 0, steps = 0, distance = 0, moves = 0
  let strikes = 0, attacks = '', beforePositions = initial.players.map(p => p.pos)
  const participants = new Set<Seat>()
  function trace(before: typeof initial, events: Event[]) {
    const tick = before.tick + 1
    if (tick > 1) {
      let moved = false
      for (const [i, p] of before.players.entries()) {
        const d = dist(beforePositions[i]!, p.pos)
        moved ||= d > 0.001
        if (tick <= 61 && (role === 'same' || role === 'mixed' || p.id !== seat)) {
          distance += d
          if (d > 0.001) steps++
        }
      }
      beforePositions = before.players.map(p => p.pos)
      still = moved ? 0 : still + 1
      stationary = Math.max(stationary, still)
    }
    quiet++
    for (const e of events) {
      if (e.type === 'action') {
        if (e.id === seat && incoming > 0 && incoming < tick && tick <= incoming + 45 &&
          e.kind !== 'recall' && !response) response = tick
        if (e.kind === 'recall' || e.kind === 'dash') continue
        first ||= tick
        quiet = 0
        strikes++
        participants.add(e.id)
        if (e.id === seat) { attack ||= tick; attacks += e.kind[0] }
        else incoming ||= tick
      }
      if (e.type === 'parry' && e.id === seat) parries++
      if (e.type === 'push' && e.id === seat) pushes++
      if (e.type === 'death') {
        if (e.cause === 'fall') falls++
        if (e.id === seat) { out = tick; cause = e.cause }
      }
      if (e.type === 'recallRejected') illegal++
    }
    wait = Math.max(wait, quiet)
  }
  const game = simulate(initial, entries, trace, (strategy, level) => {
    if (level !== 'easy' && level !== 'normal') return candidate(strategy, level, 'base')
    const bot = candidate(strategy, level, lineup[level])
    const offset = firstObservation(strategy, profiles[level]), interval = profiles[level].interval
    const id = label + '/' + level
    const time = timers.get(id) ?? { all: meter(), active: meter() }
    timers.set(id, time)
    return sight => {
      const t = performance.now()
      const input = bot(sight)
      const elapsed = (performance.now() - t) * 1000
      time.all.add(elapsed)
      if (sight.world.tick % interval === offset) time.active.add(elapsed)
      if (sight.world.tick < 60 && input.move && Math.hypot(input.move.x, input.move.y) > 0.001) moves++
      return input
    }
  })
  const record = verify(game)
  const { state, result } = game
  assert.equal(illegal, 0)
  if (state.players.every((p, i) => dist(beforePositions[i]!, p.pos) <= 0.001)) stationary = Math.max(stationary, still + 1)
  const limit = role === 'same' || role === 'mixed' ? 4 : 3
  const enemyMoves = Math.round(moves * 10 / (role === 'mixed' ? 2 : limit)) / 10
  const row = { map, serial, turn, seat, seed, strategies: entries.map(e => e.strategy).join('|'),
    mode: role === 'mixed' ? 'mixed' : mode, role, label, out, survival: out || state.tick, cause,
    early: Number(out > 0 && out <= 120), silent: Number(out > 0 && !attack), attack, attacks, incoming, response,
    parries, pushes, first, strikes, participants: participants.size, wait, stationary, steps: +(steps / limit).toFixed(2),
    distance: +(distance / limit).toFixed(3), moves: enemyMoves, ticks: state.tick, falls,
    winner: result.winner ?? 'draw', reason: result.reason, illegal, mismatch: 0 }
  return { row, record }
}

export type Row = ReturnType<typeof observe>['row']
const rows: Row[] = []
const examples: Record<string, unknown> = {}
function paired(mode: Low, role: Role, map: MapId, serial: number, turn: number) {
  const matches = selections.map(([name, lineup]) => observe(mode, role, map, serial, turn, name, lineup))
  for (const match of matches) rows.push(match.row)
  if (key !== 'holdout' || role !== 'still' && role !== 'sparring') return
  const control = matches[0]!, proposal = matches[1]!
  const delta = control.row.early - proposal.row.early
  const type = role === 'still' ? proposal.row.early ? 'still-early' : '' :
    delta > 0 ? 'saved' : delta < 0 ? 'lost' : ''
  if (type) examples[mode + '-' + type] ??= { control, proposal }
}

function summarize(sample: Row[]) {
  const n = sample.length
  const count = (fn: (r: Row) => unknown) => sample.filter(fn).length
  const q = (fn: (r: Row) => number, p = 0.5) => sample.map(fn).sort((a, b) => a - b)[Math.ceil(n * p) - 1]!
  const side = ['A', 'B', 'C', 'D'].map(s => count(r => r.seat === s && r.early))
  return { n, early: count(r => r.early), silent: count(r => r.silent), p10: q(r => r.survival, 0.1),
    median: q(r => r.survival), side: side.join('|'), attack: count(r => r.attack),
    counter: count(r => r.parries || r.pushes), response: count(r => r.response), win: count(r => r.winner === r.seat),
    all: count(r => r.participants === 4), draw: count(r => r.winner === 'draw'),
    time: count(r => r.reason === 'time'), fall: count(r => r.falls), first: q(r => r.first),
    gap95: q(r => r.wait, 0.95), gapMax: q(r => r.wait, 1), stillMax: q(r => r.stationary, 1),
    steps: q(r => r.steps), distance: q(r => r.distance), end: q(r => r.ticks) }
}

const start = performance.now()
for (const map of mapIds) {
  for (let serial = plan.start; serial < plan.start + plan.count; serial++) {
    for (let turn = 0; turn < 4; turn++) {
      for (const mode of levelsHere) for (const role of plan.legacy ? [plan.legacy] : roles) paired(mode, role, map, serial, turn)
      if (plan.mixed) paired('easy', 'mixed', map, serial, turn)
    }
    if (performance.now() - start > 12 * 60_000) throw Error('超出單組時間預算')
  }
  console.log(map, rows.length, '局已核對')
}
const tables = [...new Set(rows.map(r => r.mode + '/' + r.role))].flatMap(group => selections.map(([label]) => {
  const selected = rows.filter(r => r.mode + '/' + r.role === group && r.label === label)
  const baseline = rows.filter(r => r.mode + '/' + r.role === group && r.label === 'base')
  const paired = (value: number) => selected.filter((r, i) => baseline[i]!.early - r.early === value).length
  const maps = mapIds.map(map => ({ map, ...summarize(selected.filter(r => r.map === map)) }))
  return { group, label, ...summarize(selected), saved: paired(1), lost: paired(-1),
    tight: maps.filter(r => r.early > r.n * 0.25 || r.silent > r.n * 0.1).length, maps }
}))
const costs = [...timers].map(([label, t]) => ({ label, total: t.all.summary(), decisions: t.active.summary() }))
const fields = Object.keys(rows[0]!) as (keyof Row)[]
const csv = Buffer.from([fields.join(','), ...rows.map(r => fields.map(f => r[f]).join(','))].join('\n') + '\n')
const info = { key, version: arenaVersion, node: process.version, maps: mapIds, plan, profiles, variants,
  games: rows.length, seconds: (performance.now() - start) / 1000, costs, tables }
export type OpeningInfo = typeof info
const out = process.argv.includes('--write') ? new URL('data/', folder) : new URL('dist/', folder)
mkdirSync(out, { recursive: true })
const write = (suffix: string, raw: Buffer) => writeFileSync(new URL(key + suffix, out), gzipSync(raw, { level: 9 }))
write('.csv.gz', csv)
write('.json.gz', Buffer.from(JSON.stringify(info) + '\n'))
if (Object.keys(examples).length) write('-cases.json.gz', Buffer.from(JSON.stringify(examples) + '\n'))
if (process.argv.includes('--check')) {
  const saved = (ext: string) => gunzipSync(readFileSync(new URL('data/' + key + ext, folder)))
  assert.ok(saved('.csv.gz').equals(csv), '逐局資料與保存版不符')
  const archive = JSON.parse(saved('.json.gz').toString()) as OpeningInfo
  assert.deepEqual(archive.plan, plan)
  assert.deepEqual(archive.profiles, profiles)
  assert.deepEqual(archive.tables, tables)
  for (const [, lineup] of selections) for (const v of Object.values(lineup)) {
    assert.deepEqual(archive.variants[v], variants[v])
  }
  if (Object.keys(examples).length) {
    assert.deepEqual(JSON.parse(saved('-cases.json.gz').toString()), JSON.parse(JSON.stringify(examples)))
  }
}
console.table(tables.map(({ maps, ...summary }) => summary))
console.table(costs.map(r => ({ label: r.label, all: r.total.us, decision: r.decisions.us })))
console.log({ key, games: rows.length, seconds: info.seconds })
