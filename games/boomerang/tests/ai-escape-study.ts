import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync, gunzipSync } from 'node:zlib'
import { levels, profiles, type Difficulty } from '../ai/profiles.ts'
import { firstObservation } from '../ai/tactics.ts'
import { arenaVersion, createState, getMap, mapIds, type MapId, type Mode, type Seat } from '../index.ts'
import { dist } from '../core/geometry.ts'
import { simulate, verify } from './maps-roster.ts'
import { experiment, navigation } from './ai-escape-bot.ts'

type Role = 'still' | 'sparring' | 'same' | 'mixed'
type Tier = Difficulty | 'mixed'
const orders = [[1, 2, 3], [2, 1, 3], [1, 3, 2], [3, 2, 1], [2, 3, 1], [3, 1, 2]]
export const plans = {
  explore: { start: 211001, count: 6 },
  holdout: { start: 281001, count: 24 },
}
export type Batch = keyof typeof plans
const conditions = {
  base: { route: 'base', opening: false },
  route: { route: 'route', opening: false },
  opening: { route: 'base', opening: true },
  both: { route: 'route', opening: true },
} as const
export type Label = keyof typeof conditions
export type Setup = { mode: Tier, role: Role, map: MapId, serial: number, turn: number }

function seatOrder({ mode, role, serial, turn }: Setup) {
  const modes: readonly Mode[] = role === 'mixed' || mode === 'mixed' ? levels :
    [role === 'same' ? mode : role, mode, mode, mode]
  const order = [0, ...orders[(serial - 1) % 6]!]
  return modes.map((_, p) => {
    const k = order[(p + 4 - turn) % 4]!
    return { mode: modes[k]!, strategy: (Math.imul(serial, 2654435761) + Math.imul(k + 1, 2246822519)) >>> 0 }
  })
}

// 計時只在測試外層，保留向上取整的微秒分布和 p95。所有參與者每刻各呼叫一次。
function meter() {
  let n = 0
  const histogram = new Map<number, number>()
  return {
    add(t: number) {
      const us = Math.ceil(t)
      n++
      histogram.set(us, (histogram.get(us) ?? 0) + 1)
    },
    stats() {
      let total = 0
      for (const [us, times] of [...histogram.entries()].sort(([a], [b]) => a - b)) {
        total += times
        if (total >= Math.ceil(n * 0.95)) return { n, us }
      }
      return { n, us: 0 }
    },
  }
}
type Timers = Map<string, { all: ReturnType<typeof meter>, active: ReturnType<typeof meter> }>

export function match(setup: Setup, label: Label, timers?: Timers) {
  const { map, serial, turn } = setup
  const players = seatOrder(setup), initial = createState(serial, 'duel', 'C150', map, 4)
  const seat = initial.players[turn]!.id, policy = conditions[label]
  let prior = initial.players.map(p => p.pos)
  let frozen = 0, still = 0, quiet = 0, wait = 0, strikes = 0, first = 0, illegal = 0
  let attack = 0, incoming = 0, response = 0, parries = 0, pushes = 0, falls = 0, out = 0, cause = 'alive'
  const style: Record<Seat, string> = { A: '', B: '', C: '', D: '' }
  const game = simulate(initial, players, (s, events) => {
    if (s.tick > 0) {
      frozen = s.players.some((p, i) => dist(prior[i]!, p.pos) > 0.001) ? 0 : frozen + 1
      still = Math.max(still, frozen)
    }
    prior = s.players.map(p => p.pos)
    quiet++
    const tick = s.tick + 1
    for (const e of events) {
      if (e.type === 'action' && e.kind !== 'recall') {
        if (e.id === seat && incoming && tick > incoming && tick <= incoming + 45) response ||= tick
        if (e.kind === 'dash') continue
        first ||= tick
        strikes++
        quiet = 0
        if (style[e.id].length < 3) style[e.id] += e.kind[0]
        if (e.id === seat) attack ||= tick
        else incoming ||= tick
      }
      if (e.type === 'death') {
        if (e.id === seat) { out = tick; cause = e.cause }
        if (e.cause === 'fall') falls++
      }
      if (e.type === 'recallRejected') illegal++
      if (e.type === 'parry' && e.id === seat) parries++
      if (e.type === 'push' && e.id === seat) pushes++
    }
    wait = Math.max(quiet, wait)
  }, (seed, mode) => {
    const bot = experiment(seed, mode, policy.route, mode === 'normal' && policy.opening ? 'curveNormal' : 'base')
    if (!timers || mode === 'fixed' || mode === 'still' || mode === 'sparring') return bot
    const id = label + '/' + mode
    const clock = timers.get(id) ?? { all: meter(), active: meter() }
    timers.set(id, clock)
    const offset = firstObservation(seed, profiles[mode]), every = profiles[mode].interval
    return v => {
      const started = performance.now()
      const input = bot(v)
      const elapsed = (performance.now() - started) * 1000
      clock.all.add(elapsed)
      if (v.world.tick % every === offset) clock.active.add(elapsed)
      return input
    }
  })
  const record = verify(game)
  const { state, result } = game
  if (state.players.every((p, i) => dist(prior[i]!, p.pos) <= 0.001)) still = Math.max(still, frozen + 1)
  assert.equal(illegal, 0)
  const lines = Object.values(style)
  const row = { ...setup, seat, strategies: players.map(p => p.strategy).join('|'), label,
    first, attack, incoming, response, parries, pushes, strikes, participants: lines.filter(Boolean).length,
    style: lines.map(s => s || '-').sort().join('|'), out, cause, early: Number(out > 0 && out <= 120),
    silent: Number(out > 0 && !attack), survival: out || state.tick, falls, wait, still, ticks: state.tick,
    winner: result.winner ?? 'draw', reason: result.reason, illegal, mismatch: 0, different: 0 }
  return { row, record }
}
export type EscapeRow = ReturnType<typeof match>['row']

function run(batch: Batch) {
  const plan = plans[batch]
  const rows: EscapeRow[] = [], examples: Record<string, unknown> = {}
  const timers: Timers = new Map()
  const started = performance.now()
  function compare(setup: Setup) {
    function single(label: Label) {
      const game = match(setup, label, timers)
      rows.push(game.row)
      return game
    }
    function compareRoute(a: ReturnType<typeof match>, b: ReturnType<typeof match>) {
      const different = JSON.stringify(a.record.frames) !== JSON.stringify(b.record.frames)
      if (!getMap(setup.map).holes.length) assert.ok(!different)
      b.row.different = Number(different)
      if (b.row.wait > 420) examples['long-' + b.row.label] ??= { before: a, after: b }
    }
    const base = single('base'), route = single('route')
    compareRoute(base, route)
    if (setup.mode !== 'normal' && setup.mode !== 'mixed') return
    const opening = single('opening'), both = single('both')
    compareRoute(opening, both)
    if (setup.role === 'sparring' && base.row.early !== both.row.early) {
      examples[base.row.early ? 'saved' : 'lost'] ??= { before: base, after: both }
    }
  }

  for (const map of mapIds) {
    for (let serial = plan.start; serial < plan.start + plan.count; serial++) {
      for (let turn = 0; turn < 4; turn++) {
        for (const mode of levels) for (const role of ['still', 'sparring', 'same'] as const) {
          compare({ map, serial, turn, mode, role })
        }
        compare({ map, serial, turn, mode: 'mixed', role: 'mixed' })
      }
      if (performance.now() - started > 32 * 60_000) throw Error('超過單組時間預算')
    }
    console.log(map, rows.length, '局已重播')
  }
  const secs = (performance.now() - started) / 1000
  assert.equal(rows.length, 34 * plan.count * mapIds.length * 4)
  const fields = Object.keys(rows[0]!) as (keyof EscapeRow)[]
  const csv = [fields.join(','), ...rows.map(r => fields.map(k => r[k]).join(','))].join('\n') + '\n'
  const costs = [...timers].map(([label, time]) => ({ label, all: time.all.stats(), active: time.active.stats() }))
  const meta = { batch, plan, conditions, profiles, navigation, maps: mapIds, version: arenaVersion, games: rows.length }
  const root = new URL('../trials/ai/escape/', import.meta.url)
  const out = new URL(process.argv.includes('--write') ? 'data/' : 'dist/', root)
  mkdirSync(out, { recursive: true })
  function save(suffix: string, body: string) {
    const name = batch + suffix
    if (process.argv.includes('--check')) {
      const prior = gunzipSync(readFileSync(new URL('data/' + name, root))).toString()
      // 關閉尋路的 base 為 undefined，JSON 會略過該欄。兩端都以存檔表示比較。
      if (suffix === '.json.gz') assert.deepEqual(JSON.parse(prior).meta, JSON.parse(body).meta)
      else assert.ok(prior === body, name + ' 與保存結果不符')
    }
    writeFileSync(new URL(name, out), gzipSync(body, { level: 9 }))
  }
  save('.csv.gz', csv)
  save('.json.gz', JSON.stringify({ meta, costs, node: process.version, seconds: secs }) + '\n')
  if (batch === 'holdout') save('-cases.json.gz', JSON.stringify(examples) + '\n')
  console.log({ batch, games: rows.length, seconds: secs, slow: rows.filter(r => r.wait > 420).length })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const batch = process.argv[2]
  assert.ok(batch === 'explore' || batch === 'holdout')
  assert.ok(!process.argv.includes('--write') || !process.argv.includes('--check'))
  run(batch)
}
