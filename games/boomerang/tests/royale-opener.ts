// 單一固定腳本對三位同檔對手。只量開局風險，不能用這些數字代替真人感受。
import assert from 'node:assert/strict'
import { levels, profiles, type Difficulty } from '../ai/profiles.ts'
import { arenaVersion } from '../core/config.ts'
import { createState } from '../core/engine.ts'
import { mapIds, type MapId } from '../core/maps.ts'
import { roster, saveRows, simulate, verify } from './maps-roster.ts'

const start = performance.now()
const plan = { firstSeed: 99000, groups: 12, strategy: 0x063a137d, role: 'sparring' } as const

function trial(mapId: MapId, level: Difficulty, n: number, rotation: number) {
  const setup = roster(plan.strategy, [plan.role, level, level, level], n, rotation)
  const seed = plan.firstSeed + n, initial = createState(seed, 'duel', 'C150', mapId, 4)
  const seat = initial.players[setup.findIndex(r => r.mode === plan.role)]!.id
  let first = 0, elimination = 0, parries = 0, pushes = 0
  let cause = 'alive'
  const game = simulate(initial, setup, (before, events) => {
    for (const e of events) {
      if (!('id' in e) || e.id !== seat) continue
      if (e.type === 'action' && e.kind !== 'dash' && e.kind !== 'recall') first ||= before.tick + 1
      if (e.type === 'parry') parries++
      if (e.type === 'push') pushes++
      if (e.type === 'death') {
        elimination = before.tick + 1
        cause = e.cause
      }
    }
  })
  verify(game)
  const { result, state } = game
  return { mapId, level, seed, rotation, seat, strategies: setup.map(a => a.strategy).join('|'), ticks: state.tick,
    first, elimination, survival: elimination || state.tick, cause, parries, pushes,
    winner: result.winner ?? 'draw', reason: result.reason }
}

const rows: ReturnType<typeof trial>[] = []
for (const mapId of mapIds) for (const level of levels) {
  for (let n = 0; n < plan.groups; n++) {
    for (let rotation = 0; rotation < 4; rotation++) rows.push(trial(mapId, level, n, rotation))
  }
  assert.ok(performance.now() - start < 30 * 60_000)
}

const summary = mapIds.flatMap(mapId => levels.map(level => {
  const batch = rows.filter(r => r.mapId === mapId && r.level === level), n = batch.length
  const lives = batch.map(r => r.survival).sort((a, b) => a - b)
  const silent = batch.filter(r => r.elimination && !r.first).length
  const early = batch.filter(r => r.elimination && r.elimination <= 120).length
  return { mapId, level, n, silent, early, tight: silent > n * 0.1 || early > n * 0.25,
    counter: batch.filter(r => r.parries || r.pushes).length, won: batch.filter(r => r.winner === r.seat).length,
    draws: batch.filter(r => r.winner === 'draw').length, timeouts: batch.filter(r => r.reason === 'time').length,
    survival10: lives[Math.ceil(n * 0.10) - 1], survival50: lives[Math.ceil(n * 0.50) - 1] }
}))
console.table(summary)
console.log({ games: rows.length, ms: performance.now() - start })
saveRows('opener', rows, { version: arenaVersion, plan, profiles, summary })
