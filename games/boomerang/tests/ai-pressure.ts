// 對靜止席的時間只用來估計開場餘裕。此處沒有模擬真人反應，也不把腳本勝率當作手感。
import { writeFileSync, mkdirSync } from 'node:fs'
import { canStart, createBot, createState, gameInfo, mapIds, step, view, type Input, type Seat } from '../index.ts'
import { levels, profiles, type Difficulty } from '../ai/profiles.ts'
import { tacticalBot } from '../ai/tactics.ts'
import { length } from '../core/geometry.ts'

const plans = {
  control: { pace: false, scout: false, first: 41001 },
  pace: { pace: true, scout: false, first: 41001 },
  scout: { pace: false, scout: true, first: 41001 },
  both: { pace: true, scout: true, first: 41001 },
  engage: { pace: true, scout: true, first: 41001 },
  validate: { pace: true, scout: true, first: 81001 },
  confirm: { pace: true, scout: true, first: 91001 },
} as const
const suite = process.argv[2] as keyof typeof plans
if (!Object.hasOwn(plans, suite)) throw Error('請指定壓力組別 ' + Object.keys(plans).join(' / '))
const plan = plans[suite]
const dir = new URL('../trials/ai/dist/pressure-' + suite + '/', import.meta.url)
mkdirSync(dir, { recursive: true })
const cases = ['still', 'fixed', 'duel', 'watch', 'royale'] as const
type Scenario = (typeof cases)[number]

function trial(mode: Difficulty, scenario: Scenario, map: typeof mapIds[number], serial: number, round: number) {
  const level = { ...profiles[mode] }
  if (suite !== 'confirm') delete level.royaleScout
  if (!plan.pace) level.pace = 1
  if (!plan.scout) level.scout = 0
  if (plan.first === 41001 && suite !== 'engage') level.stagger = false
  if (plan.first === 41001 && suite !== 'engage') level.patience = 0
  const n = scenario === 'watch' || scenario === 'royale' ? 4 : 2
  let s = createState(42, 'duel', 'C150', map, n)
  const focus = s.players[round]!.id
  const bots = s.players.map((_, i) => {
    const offset = (i + n - round) % n
    const seed = (Math.imul(serial, 2654435761) + Math.imul(offset + 1, 2246822519)) >>> 0
    if (offset === 0) {
      if (scenario === 'still' || scenario === 'watch') return createBot(seed, 'still')
      if (scenario === 'fixed') return createBot(seed, 'fixed')
    }
    return tacticalBot(seed, mode, level)
  })
  let first = 0, out = 0, fall = 0, down = 0, illegal = 0
  while (!s.result) {
    const inputs: Partial<Record<Seat, Input>> = {}
    for (const [i, p] of s.players.entries()) {
      if (p.dead) continue
      const input = bots[i]!(view(s, p.id))
      const act = input.action
      if (act && (!canStart(p, act.kind) || !length(act.dir) ||
        act.kind === 'recall' && input.move && length(input.move))) illegal++
      inputs[p.id] = input
    }
    const { state, events } = step(s, inputs)
    s = state
    for (const e of events) {
      if (e.type === 'action' && e.kind !== 'dash' && e.kind !== 'recall' && !first) first = s.tick
      if (e.type !== 'death') continue
      if (e.cause === 'fall') fall++
      if (!down) down = s.tick
      if (e.id === focus) out = s.tick
    }
  }
  const winner = s.result.winner
  return { mode, scenario, map, serial, focus, first, down, out, ticks: s.tick, fall,
    result: !winner ? 'D' : winner === focus ? 'W' : 'L', reason: s.result.reason, illegal }
}

const rows: ReturnType<typeof trial>[] = []
for (const mode of levels) for (const scenario of cases) {
  const n = scenario === 'watch' || scenario === 'royale' ? 4 : 2
  for (const map of mapIds) for (let serial = plan.first; serial < plan.first + 6; serial++) {
    for (let round = 0; round < n; round++) rows.push(trial(mode, scenario, map, serial, round))
  }
}
const columns = Object.keys(rows[0]!) as (keyof typeof rows[number])[]
writeFileSync(new URL('matches.csv', dir), [columns.join(','), ...rows.map(r => columns.map(k => r[k]).join(','))].join('\n') + '\n')
const summary = levels.flatMap(mode => cases.map(scenario => {
  const sample = rows.filter(r => r.mode === mode && r.scenario === scenario)
  function q(key: 'first' | 'out' | 'down' | 'ticks', p: number) {
    const t = sample.map(r => r[key] || r.ticks).sort((a, b) => a - b)[Math.ceil(sample.length * p) - 1]!
    return Math.round(t * 100 / gameInfo.hz) / 100
  }
  return { mode, scenario, n: sample.length, first: q('first', 0.5), down: q('down', 0.5), out10: q('out', 0.1),
    out50: q('out', 0.5), out90: q('out', 0.9), end: q('ticks', 0.5), won: sample.filter(r => r.result === 'W').length,
    draw: sample.filter(r => r.result === 'D').length, fall: sample.reduce((sum, r) => sum + r.fall, 0),
    timeout: sample.filter(r => r.reason === 'time').length, illegal: sample.reduce((sum, r) => sum + r.illegal, 0) }
}))
writeFileSync(new URL('summary.json', dir), JSON.stringify({ suite, plan, profiles, summary }) + '\n')
console.table(summary)
if (summary.some(row => row.illegal)) process.exitCode = 1
