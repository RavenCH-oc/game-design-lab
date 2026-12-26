// 離線合成對戰。計時器和檔案只在實驗端使用，決策器收到的永遠是單一席位的公開視野。
import { mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { canStart, createBot, createState, gameInfo, limit, mapIds, player, recordReplay, replay,
  step, view, type Event, type Frame, type Input, type MapId, type Mode, type Seat } from '../index.ts'
import { baseline } from '../bot.ts'
import { levels, profiles } from '../ai/profiles.ts'
import { firstObservation } from '../ai/tactics.ts'
import { dist, length } from '../core/geometry.ts'

const suites = {
  initial: { first: 31001, count: 6 },
  route: { first: 31001, count: 6 },
  mix: { first: 31001, count: 6 },
  gate: { first: 31001, count: 6 },
  recover: { first: 31001, count: 6 },
  opening: { first: 51001, count: 12 },
  engage: { first: 51001, count: 12 },
  tangent: { first: 51001, count: 12 },
  channel: { first: 51001, count: 12 },
  refine: { first: 61001, count: 12 },
  check: { first: 71001, count: 12 },
  validate: { first: 81001, count: 12 },
  confirm: { first: 91001, count: 12 },
} as const
const suite = process.argv[2] as keyof typeof suites
if (!Object.hasOwn(suites, suite)) throw Error('請指定研究組別 ' + Object.keys(suites).join(' / '))
const { first, count } = suites[suite]
const sampled = suite === 'validate' || suite === 'confirm'
const dir = new URL('../trials/ai/dist/' + suite + '/', import.meta.url)
mkdirSync(dir, { recursive: true })
const modes = [...levels, 'sparring'] as const
type Agent = typeof modes[number]
const pairs = modes.flatMap((one, i) => modes.slice(0, i).map(two => [one, two]))
const seats = ['A', 'B', 'C', 'D'] as const
const seen = new Set<string>()
const timings = new Map<Agent, { calls: number[], decisions: number[] }>()
const field = {
  ticks: 0, walked: 0, throw: 0, dash: 0, kick: 0, slash: 0, recall: 0, parry: 0, pickup: 0,
  recalled: 0, push: 0, interrupt: 0, wall: 0, catch: 0, illegal: 0, opener: 0, lead: 0, repeat: 0,
}
type Counts = typeof field
type Row = {
  game: number, map: MapId, serial: number, round: number, seat: Seat, mode: Agent, opponent: Agent | 'ffa',
  seed: number, result: string, death: string, fall: string, reason: string,
  duration: number, quiet: number, still: number, first: number, active: number, mismatch: number, attacks: string,
} & Counts
const rows: Row[] = []
let games = 0

function save(file: string, value: unknown) {
  writeFileSync(new URL(file, dir), JSON.stringify(value) + '\n')
}

function strategy(serial: number, mode: Agent) {
  return (Math.imul(serial, 2654435761) + Math.imul(modes.indexOf(mode) + 1, 2246822519)) >>> 0
}

function commandOK(input: Input, ok: boolean) {
  function vector(v: Input['aim'], facing: boolean) {
    if (!v) return true
    const n = length(v)
    return n <= 1 + 1e-9 && (!facing || n >= 1e-9)
  }
  return ok && vector(input.move, false) && vector(input.aim, true) && vector(input.action?.dir, true) &&
    !(input.action?.kind === 'recall' && input.move && length(input.move))
}

function play(map: MapId, serial: number, roster: readonly Agent[], round: number) {
  const duel = roster.length === 2
  const actors = roster.map((_, i) => {
    const mode = roster[(i + round) % roster.length]!
    const seed = strategy(serial, mode)
    const timingsForMode = timings.get(mode) ?? { calls: [], decisions: [] }
    timings.set(mode, timingsForMode)
    return { id: seats[i]!, mode, seed, ai: createBot(seed, mode), stats: { ...field }, fall: '', attacks: '', streak: 0,
      offset: mode === 'sparring' ? 0 : firstObservation(seed, profiles[mode]),
      interval: mode === 'sparring' ? baseline.interval : profiles[mode].interval, timings: timingsForMode }
  })
  let s = createState(42, 'duel', 'C150', map, duel ? 2 : 4)
  const frames: Frame[] = [], events: Event[][] = []
  let quiet = 0, still = 0, longestQuiet = 0, longestStill = 0, first = 0
  const initiative = new Set<Seat>()
  games++
  while (!s.result && s.tick < limit) {
    const inputs: Partial<Record<Seat, Input>> = {}
    for (const actor of actors) {
      const p = player(s, actor.id)
      if (p.dead) continue
      const sight = view(s, actor.id)
      const start = performance.now()
      const input = actor.ai(sight)
      const elapsed = (performance.now() - start) * 1000
      actor.timings.calls.push(elapsed)
      if (s.tick % actor.interval === actor.offset) actor.timings.decisions.push(elapsed)
      actor.stats.ticks++
      if (!actor.stats.opener && input.move && length(input.move)) {
        const across = p.pos.y * input.move.x - p.pos.x * input.move.y
        actor.stats.opener = Math.abs(across) < 0.05 ? 2 : Math.sign(across)
      }
      if (!commandOK(input, !input.action || canStart(p, input.action.kind))) actor.stats.illegal++
      inputs[actor.id] = input
    }
    const next = step(s, inputs)
    let moving = false
    for (const actor of actors) {
      const distance = dist(player(s, actor.id).pos, player(next.state, actor.id).pos)
      if (distance > 0.001) {
        moving = true
        actor.stats.walked++
      }
    }
    s = next.state
    frames.push(next.frame)
    events.push(next.events)
    still = moving ? 0 : still + 1
    quiet++
    for (const e of next.events) {
      if (!('id' in e)) continue
      const who = actors.find(a => a.id === e.id)!
      if (e.type === 'death') who.fall = e.fallKind ?? ''
      if (e.type === 'action') {
        who.stats[e.kind]++
        if (e.kind !== 'dash' && e.kind !== 'recall') {
          const code = e.kind[0]!
          who.streak = who.attacks.endsWith(code) ? who.streak + 1 : 1
          who.attacks += code
          if (!who.stats.lead) who.stats.lead = s.tick
          who.stats.repeat = Math.max(who.stats.repeat, who.streak)
          if (!first) first = s.tick
          if (first === s.tick) initiative.add(e.id)
          quiet = 0
        }
      } else if (e.type in field) who.stats[e.type as keyof Counts]++
    }
    longestQuiet = Math.max(longestQuiet, quiet)
    longestStill = Math.max(longestStill, still)
  }
  if (!s.result) throw Error('超出時限')
  const record = recordReplay(s, frames)
  const checked = replay(JSON.parse(JSON.stringify(record)))
  const mismatch = Number(JSON.stringify(checked.events) !== JSON.stringify(events) ||
    JSON.stringify(checked.state) !== JSON.stringify(s))
  for (const [i, a] of actors.entries()) {
    const result = !s.result.winner ? 'D' : s.result.winner === a.id ? 'W' : 'L'
    rows.push({ game: games, map, serial, round, seat: a.id, mode: a.mode,
      opponent: duel ? actors[1 - i]!.mode : 'ffa', seed: a.seed, result,
      death: s.result.deaths.find(d => d.id === a.id)?.cause ?? '', fall: a.fall, reason: s.result.reason,
      duration: s.tick, quiet: longestQuiet, still: longestStill, first, active: Number(initiative.has(a.id)),
      mismatch, attacks: a.attacks, ...a.stats })
    const sample = duel ? 'master-' + result : 'ffa'
    if (mismatch || a.stats.illegal || sampled && a.mode === 'master' && !seen.has(sample)) {
      const file = mismatch || a.stats.illegal ? 'invalid-' + games : sample
      const { frames, ...header } = record
      const changes = frames.flatMap((f, i) => !i || !isDeepStrictEqual(f, frames[i - 1]) ? [[i, f]] : [])
      save(file + '.json', { ...header, game: games, ticks: s.tick, changes, result: s.result,
        digest: createHash('sha256').update(JSON.stringify(events)).digest('hex') })
      seen.add(sample)
    }
  }
}

function quantile(values: number[], p: number) {
  return values.sort((a, b) => a - b)[Math.ceil(values.length * p) - 1] ?? 0
}

function total(matches: Row[], mode: Mode, opponent: string) {
  const W = matches.filter(r => r.result === 'W').length
  const D = matches.filter(r => r.result === 'D').length
  const L = matches.length - W - D
  const fraction = (n: number) => Math.round(1000 * n / matches.length) / 10
  const pct = (p: number, key: 'duration' | 'quiet' | 'still') =>
    Math.round(quantile(matches.map(r => r[key]), p) * 10 / gameInfo.hz) / 10
  const totals = { ...field }
  for (const r of matches) for (const key of Object.keys(totals) as (keyof Counts)[]) totals[key] += r[key]
  return { mode, opponent, W, D, L, score: fraction(W + D / 2),
    time: fraction(matches.filter(r => r.reason === 'time').length), median: pct(0.5, 'duration'),
    quiet95: pct(0.95, 'quiet'), still95: pct(0.95, 'still'), totals }
}

const start = performance.now()
for (const map of mapIds) for (let i = 0; i < count; i++) {
  if (performance.now() - start > 20 * 60_000) throw Error('單輪測試超過時間限制')
  for (const pair of pairs) for (const round of [0, 1]) play(map, first + i, pair, round)
  for (const round of [0, 1, 2, 3]) play(map, first + i, levels, round)
}
const elapsed = (performance.now() - start) / 1000
const columns = Object.keys(rows[0]!) as (keyof Row)[]
writeFileSync(new URL('matches.csv', dir), [columns.join(','), ...rows.map(r => columns.map(k => r[k]).join(','))].join('\n') + '\n')
const outcomes = [...pairs.map(([mode, opponent]) =>
  total(rows.filter(r => r.mode === mode && r.opponent === opponent), mode!, opponent!)),
  ...levels.map(mode => total(rows.filter(r => r.mode === mode && r.opponent === 'ffa'), mode, 'ffa'))]
const latency = [...timings].map(([mode, { calls, decisions }]) => ({
  mode, calls: calls.length, active: decisions.length, allP95us: Math.ceil(quantile(calls, 0.95)),
  activeP95us: Math.ceil(quantile(decisions, 0.95)), activeP99us: Math.ceil(quantile(decisions, 0.99)),
}))
const mismatch = rows.filter(r => r.mismatch).length, illegal = rows.reduce((sum, r) => sum + r.illegal, 0)
save('summary.json', { suite, first, count, games, mismatch, illegal, strategy: profiles, baseline, outcomes, latency,
  elapsed, node: process.version, os: process.platform, arch: process.arch })
console.table(outcomes.map(({ totals, ...item }) => item))
console.table(latency)
console.log({ suite, games, mismatch, illegal, elapsed })
if (mismatch || illegal) process.exitCode = 1
