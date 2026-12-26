import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { profiles } from '../ai/profiles.ts'
import { baseline, type Mode } from '../bot.ts'
import { arenaVersion, gameInfo, settings as c } from '../core/config.ts'
import { createState } from '../core/engine.ts'
import { dist, sub, wall } from '../core/geometry.ts'
import { mapIds, type MapId } from '../core/maps.ts'
import type { Event, Frame, Seat, State } from '../core/types.ts'
import { mixed, roster, saveRows, simulate, verify } from './maps-roster.ts'

const plans = {
  smoke: { base: 60000, strategy: 0x19f9074a, pairs: 1, quartets: 1 },
  refine: { base: 63000, strategy: 0x4084136b, pairs: 8, quartets: 4 },
  validate: { base: 96000, strategy: 0xc02ea7d5, pairs: 16, quartets: 8 },
} as const
const suite = process.argv[2] as keyof typeof plans
if (!Object.hasOwn(plans, suite)) throw Error('請選擇 smoke、refine 或 validate。首輪 explore 由 cac82c3 重現。')
const plan = plans[suite]
const save = process.argv.includes('--write') && !process.argv.includes('--check') && suite !== 'smoke'
const out = new URL('../trials/maps/', import.meta.url)
const started = performance.now()
const pairs = [['sparring', 'hard'], ['easy', 'normal'], ['normal', 'hard'], ['hard', 'master']] as const
const samples: Record<string, string> = {}

function observe() {
  const lastThreat = new Map<Seat, number>(), lastParry = new Map<Seat, number>(), firstAction = new Map<Seat, number>()
  const deaths: string[] = []
  const counts = { throws: 0, slashes: 0, kicks: 0, pushes: 0, parries: 0, ripostes: 0, pickups: 0, recalls: 0,
    walls: 0, shores: 0, freeFalls: 0, walkFalls: 0, dashFalls: 0, bodyFalls: 0, kickFalls: 0, collapses: 0,
    leadChanges: 0, meleeTicks: 0, lineTicks: 0, longestGap: 0, firstAttack: 0, firstDeath: 0 }
  let first = '', leader = '', recent = 0
  function check(s: State, events: Event[]) {
    const tick = s.tick + 1
    let melee = false, line = false
    for (const p of s.players) for (const q of s.players) {
      if (p.id === q.id || p.dead || q.dead) continue
      const d = dist(p.pos, q.pos)
      if (d <= 2 || (q.blade.phase === 'out' || q.blade.phase === 'back') && dist(p.pos, q.blade.pos) <= 2) {
        lastThreat.set(p.id, tick)
      }
      if (d <= c.slash && wall(p.pos, sub(q.pos, p.pos), 0, s.mapId).time === Infinity) melee = true
      if (d <= c.range + c.radius + c.blade && wall(p.pos, sub(q.pos, p.pos), c.blade, s.mapId).time === Infinity) line = true
    }
    counts.meleeTicks += +melee
    counts.lineTicks += +line
    const attacks = []
    for (const e of events) {
      if (e.type === 'action' && e.kind !== 'dash' && e.kind !== 'recall') {
        attacks.push(e.id)
        if (!firstAction.has(e.id)) firstAction.set(e.id, tick)
        if (e.kind === 'throw') counts.throws++
        if (e.kind === 'slash') counts.slashes++
        if (e.kind === 'kick') counts.kicks++
        if (tick - (lastParry.get(e.id) ?? -Infinity) <= 60) counts.ripostes++
        lastParry.delete(e.id)
      }
      if (e.type === 'parry') { counts.parries++; lastParry.set(e.id, tick) }
      if (e.type === 'push') counts.pushes++
      if (e.type === 'pickup') counts.pickups++
      if (e.type === 'recalled') counts.recalls++
      if (e.type === 'wall') counts.walls++
      if (e.type === 'shore') counts.shores++
      if (e.type !== 'death') continue
      counts.firstDeath ||= tick
      deaths.push([tick, e.id, e.cause, e.fallKind].filter(Boolean).join(':'))
      if (e.cause === 'kick') counts.kickFalls++
      if (e.cause === 'collapse') counts.collapses++
      if (e.fallKind === 'body') counts.bodyFalls++
      if (e.fallKind === 'walk') counts.walkFalls++
      if (e.fallKind === 'dash') counts.dashFalls++
      if ((e.fallKind === 'walk' || e.fallKind === 'dash') && tick - (lastThreat.get(e.id) ?? 0) >= 30) counts.freeFalls++
    }
    if (!attacks.length) return
    counts.longestGap = Math.max(counts.longestGap, tick - recent - 1)
    recent = tick
    counts.firstAttack ||= tick
    first ||= attacks.length === 1 ? attacks[0]! : 'tie'
    if (attacks.length !== 1) return
    if (leader && leader !== attacks[0]) counts.leadChanges++
    leader = attacks[0]!
  }
  function finish(s: State) {
    counts.longestGap = Math.max(counts.longestGap, s.tick - recent)
    return { first, acted: firstAction.size, attacksAt: s.players.map(p => firstAction.get(p.id) ?? 0).join('|'),
      deaths: deaths.join('|'), ...counts }
  }
  return { check, finish }
}

function match(mapId: MapId, modes: readonly Mode[], series: number, rotation: number) {
  const seats = modes.length === 4 ? 4 : 2, seed = plan.base + series
  const setup = roster(plan.strategy, modes, series, rotation)
  const log = observe()
  const run = simulate(createState(seed, 'duel', 'C150', mapId, seats), setup, log.check)
  const recorded = verify(run)
  const { state: s, result } = run
  const row = { mapId, seats, seed, rotation, modes: setup.map(p => p.mode).join('|'),
    strategies: setup.map(p => p.strategy).join('|'), ticks: s.tick, winner: result.winner ?? 'draw',
    reason: result.reason, ...log.finish(s) }
  if (suite === 'validate') {
    const labels = [mapId + '-' + seats, row.freeFalls && 'free-fall', row.kickFalls && 'kick',
      row.reason === 'time' && 'timeout', row.reason === 'double' && (seats === 4 ? 'wipe' : 'double')]
    let file = ''
    for (const label of labels) if (label && !samples[label]) {
      samples[label] = file || label
      if (file) continue
      file = label
      if (!save) continue
      const { frames, ...header } = recorded
      const changes: [number, Frame][] = []
      let last = ''
      frames.forEach((frame, i) => {
        const encoded = JSON.stringify(frame)
        if (encoded !== last) changes.push([i, frame])
        last = encoded
      })
      const record = { ...header, ticks: s.tick, result: s.result, changes }
      mkdirSync(new URL('replays/', out), { recursive: true })
      writeFileSync(new URL('replays/' + label + '.json', out), JSON.stringify(record) + '\n')
    }
  }
  return row
}

type Row = ReturnType<typeof match>
const rows: Row[] = []
for (const mapId of mapIds) {
  for (const [i, modes] of pairs.entries()) for (let n = 0; n < plan.pairs; n++) {
    for (let side = 0; side < 2; side++) rows.push(match(mapId, modes, i * 100 + n, side))
  }
  for (let n = 0; n < plan.quartets; n++) {
    const modes = mixed(n)
    for (let side = 0; side < 4; side++) rows.push(match(mapId, modes, 1000 + n, side))
  }
  assert.ok(performance.now() - started < 30 * 60_000)
}

const round = (n: number) => +n.toFixed(3)
const contested = (r: Row) => !!(r.parries || r.pushes)
const summary = mapIds.flatMap(mapId => [2, 4].map(seats => {
  const sample = rows.filter(r => r.mapId === mapId && r.seats === seats)
  const control = rows.filter(r => r.mapId === 'island-3' && r.seats === seats)
  const n = sample.length
  sample.forEach((r, i) => {
    const b = control[i]!
    assert.ok(b.seed === r.seed && b.rotation === r.rotation && b.modes === r.modes && b.strategies === r.strategies)
  })
  const mean = (value: (r: Row, i: number) => number) => round(sample.reduce((sum, r, i) => sum + value(r, i), 0) / n)
  const seconds = (fraction: number) => round(sample.map(r => r.ticks).sort((a, b) => a - b)[Math.ceil(n * fraction) - 1]! / 60)
  const sum = (value: (r: Row) => number) => sample.reduce((total, row) => total + value(row), 0)
  return { mapId, seats, n, mean: mean(r => r.ticks / 60), p50: seconds(0.5), p95: seconds(0.95),
    deltaSeconds: mean((r, i) => (r.ticks - control[i]!.ticks) / 60),
    wipes: sum(r => +(r.reason === 'double')), times: sum(r => +(r.reason === 'time')),
    allActed: sum(r => +(r.acted === r.seats)), contested: sum(r => +contested(r)),
    gained: sample.filter((r, i) => contested(r) && !contested(control[i]!)).length,
    lost: sample.filter((r, i) => !contested(r) && contested(control[i]!)).length,
    free: sum(r => r.freeFalls), walking: sum(r => r.walkFalls), dashing: sum(r => r.dashFalls), body: sum(r => r.bodyFalls),
    kick: sum(r => r.kickFalls), collapse: sum(r => r.collapses), parries: sum(r => r.parries), pushes: sum(r => r.pushes),
    ripostes: sum(r => r.ripostes), switches: mean(r => r.leadChanges),
    firstWins: sum(r => +(r.winner === r.first)), firstSolo: sum(r => +(r.first.length === 1)),
    quiet5s: sum(r => +(r.longestGap >= 300)), melee: mean(r => r.meleeTicks / 60), open: mean(r => r.lineTicks / 60) }
}))
const effects = mapIds.slice(1).flatMap(mapId => [2, 4].map(seats => {
  const control = mapId === 'harbor-1' ? 'island-3' : 'harbor-1'
  const a = rows.filter(r => r.mapId === mapId && r.seats === seats)
  const b = rows.filter(r => r.mapId === control && r.seats === seats)
  const net = new Map<number, number>()
  const delta = (measure: (r: Row) => number) => a.reduce((n, r, i) => n + measure(r) - measure(b[i]!), 0)
  for (const [i, r] of a.entries()) net.set(r.seed, (net.get(r.seed) ?? 0) + +contested(r) - +contested(b[i]!))
  const changes = [...net.values()]
  return { mapId, control, seats, seeds: changes.length, n: a.length,
    deltaSeconds: round(delta(r => r.ticks) / (60 * a.length)),
    deltaContested: delta(r => +contested(r)), deltaKickFalls: delta(r => r.kickFalls), deltaFree: delta(r => r.freeFalls),
    groupsUp: changes.filter(n => n > 0).length, groupsSame: changes.filter(n => n === 0).length,
    groupsDown: changes.filter(n => n < 0).length }
}))
console.table(summary)
console.table(effects)
console.log({ suite, matches: rows.length, ms: performance.now() - started, samples })
if (suite !== 'smoke') {
  const data = { suite, plan, rules: gameInfo.version, version: arenaVersion, brake: 'C150', pairs, profiles, baseline,
    samples, summary, effects }
  saveRows(suite, rows, data)
}
