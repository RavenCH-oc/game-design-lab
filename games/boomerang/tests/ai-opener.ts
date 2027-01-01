// 只在本實驗替換普通四人試探參數，不改對戰規則或其他難度。
import { mkdirSync, writeFileSync } from 'node:fs'
import { canStart, createState, mapIds, recordReplay, replay, step, view,
  type Event, type Frame, type Input, type Seat } from '../index.ts'
import { levels, profiles } from '../ai/profiles.ts'
import { tacticalBot } from '../ai/tactics.ts'
import { length } from '../core/geometry.ts'

const scenarios = ['watch', 'royale', 'mixed'] as const
function play(map: typeof mapIds[number], serial: number, scenario: typeof scenarios[number], round: number,
  scout: number) {
  let s = createState(42, 'duel', 'C150', map, 4)
  const focus = s.players[round]!.id
  const bots = s.players.map((_, i) => {
    const offset = (i + 4 - round) % 4
    const seed = (Math.imul(serial, 2654435761) + Math.imul(offset + 1, 2246822519)) >>> 0
    if (scenario === 'watch' && !offset) return () => ({})
    const mode = scenario === 'mixed' ? levels[offset]! : 'normal'
    return tacticalBot(seed, mode, mode === 'normal' ? { ...profiles.normal, royaleScout: scout } : profiles[mode])
  })
  const frames: Frame[] = [], events: Event[][] = [], attackers = new Set<Seat>()
  let out = 0, first = 0, falls = 0, invalid = 0
  while (!s.result) {
    const inputs: Partial<Record<Seat, Input>> = {}
    for (const [i, p] of s.players.entries()) {
      if (p.dead) continue
      const input: Input = bots[i]!(view(s, p.id))
      const cmd = input.action
      if (cmd && (!canStart(p, cmd.kind) || !length(cmd.dir) ||
        cmd.kind === 'recall' && input.move && length(input.move))) invalid++
      inputs[p.id] = input
    }
    const next = step(s, inputs)
    s = next.state
    frames.push(next.frame)
    events.push(next.events)
    for (const e of next.events) {
      if (e.type === 'action' && e.kind !== 'dash' && e.kind !== 'recall') {
        attackers.add(e.id)
        first ||= s.tick
      }
      if (e.type === 'death') {
        if (e.id === focus) out = s.tick
        if (e.cause === 'fall') falls++
      }
    }
  }
  const checked = replay(JSON.parse(JSON.stringify(recordReplay(s, frames))))
  const mismatch = Number(JSON.stringify(events) !== JSON.stringify(checked.events) ||
    JSON.stringify(s) !== JSON.stringify(checked.state))
  return { map, serial, scenario, round, scout, out, first, ticks: s.tick, attacks: attackers.size,
    focusAttack: Number(attackers.has(focus)), winner: s.result.winner ?? '', reason: s.result.reason,
    falls, invalid, mismatch }
}

const rows: ReturnType<typeof play>[] = []
for (const map of mapIds) for (let serial = 71001; serial <= 71012; serial++) {
  for (const scenario of scenarios) for (let round = 0; round < 4; round++) {
    for (const scout of [45, 69]) rows.push(play(map, serial, scenario, round, scout))
  }
}
const dir = new URL('../trials/ai/dist/opener/', import.meta.url)
mkdirSync(dir, { recursive: true })
const keys = Object.keys(rows[0]!) as (keyof typeof rows[number])[]
writeFileSync(new URL('matches.csv', dir), [keys.join(','), ...rows.map(r => keys.map(k => r[k]).join(','))].join('\n') + '\n')
const summary = scenarios.flatMap(scenario => [45, 69].map(scout => {
  const r = rows.filter(v => v.scenario === scenario && v.scout === scout)
  const quantile = (p: number) => r.map(v => v.out || v.ticks).sort((a, b) => a - b)[Math.ceil(r.length * p) - 1]
  return { scenario, scout, n: r.length, p10: quantile(0.1), median: quantile(0.5), all: r.filter(v => v.attacks === 4).length,
    focus: r.filter(v => v.focusAttack).length, double: r.filter(v => v.reason === 'double').length,
    time: r.filter(v => v.reason === 'time').length, falls: r.reduce((sum, v) => sum + v.falls, 0),
    invalid: r.filter(v => v.invalid || v.mismatch).length }
}))
writeFileSync(new URL('summary.json', dir), JSON.stringify(summary) + '\n')
console.table(summary)
if (summary.some(r => r.invalid)) process.exitCode = 1
