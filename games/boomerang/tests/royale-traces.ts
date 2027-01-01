// 先從保留組產生輸入，再換席重播整局。檢驗累積偏差時不讓 AI 重新決策。
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createState, player, step } from '../core/engine.ts'
import { mapIds, type MapId } from '../core/maps.ts'
import type { Seat } from '../core/types.ts'
import { mixed, roster, simulate, verify } from './maps-roster.ts'
import { permutations } from './royale-orders.ts'

const source = new URL('../trials/maps/', import.meta.url)
const { plan } = JSON.parse(readFileSync(new URL('validate.json', source), 'utf8')) as {
  plan: { base: number, quartets: number, strategy: number }
}
const original = permutations[0]!
const started = performance.now()

function physical({ state, frame, events }: ReturnType<typeof step>, ids: Seat[]) {
  const actors = ids.map(id => {
    const { id: seat, team, ...p } = player(state, id)
    const local = events.filter(e => 'id' in e && e.id === id).map(e => ({ ...e, id: null }))
    return [p, frame[id], state.pending[id], state.paths[id], local, state.result?.deaths.find(d => d.id === id)?.cause]
  })
  const shared = events.filter(e => e.type === 'warning' || e.type === 'shrink')
  const winner = state.result?.winner
  return JSON.stringify([state.tick, actors, shared, state.result?.reason, winner ? ids.indexOf(winner) : null])
}

function trace(mapId: MapId, n: number, rotation: number) {
  const series = 1000 + n, seed = plan.base + series
  const initial = createState(seed, 'duel', 'C150', mapId, 4)
  const game = simulate(initial, roster(plan.strategy, mixed(n), series, rotation))
  verify(game)
  const expected: string[] = []
  for (const [j, ids] of permutations.entries()) {
    let current = structuredClone(initial)
    current.players.forEach((p, i) => {
      p.id = ids[i]!
      p.team = original.indexOf(p.id) + 1
    })
    for (const [i, frame] of game.frames.entries()) {
      if (j) current.players.reverse()
      const inputs = Object.fromEntries(ids.map((id, k) => [id, frame[original[k]!]]))
      const next = step(current, inputs), actual = physical(next, ids)
      if (j === 0) expected.push(actual)
      else if (actual !== expected[i]) throw Error(JSON.stringify({ mapId, seed, rotation, ids, tick: i + 1 }))
      current = next.state
    }
    assert.equal(current.tick, game.state.tick)
    if (j === 0) assert.deepEqual(current, game.state)
  }
  return { mapId, seed, rotation, ticks: game.state.tick }
}

const rows = []
for (const mapId of mapIds) for (let n = 0; n < plan.quartets; n++) {
  for (let rotation = 0; rotation < 4; rotation++) rows.push(trace(mapId, n, rotation))
  assert.ok(performance.now() - started < 30 * 60_000)
}
const totals = { games: rows.length, variants: permutations.length,
  steps: rows.reduce((sum, row) => sum + row.ticks * permutations.length, 0) }
console.log(totals)
if (process.argv.includes('--write')) {
  writeFileSync(new URL('traces.json', source), JSON.stringify({ totals, rows }, null, 2) + '\n')
}
