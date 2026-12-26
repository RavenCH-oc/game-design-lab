// 合成近身場面。固定幾何和招式後重分四個席位，交替反轉儲存順序。
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { settings as c } from '../core/config.ts'
import { createState, player, step } from '../core/engine.ts'
import { add, bounds, dist, scale, sub, unit } from '../core/geometry.ts'
import { getMap, mapIds, type MapId } from '../core/maps.ts'
import { canStand } from '../core/recovery.ts'
import type { Input, Seat, Vec } from '../core/types.ts'

const permutations = Array.from({ length: 24 }, (_, k) => {
  const pool: Seat[] = ['A', 'B', 'C', 'D']
  return [4, 3, 2, 1].map(n => {
    const index = k % n
    k = Math.floor(k / n)
    return pool.splice(index, 1)[0]!
  })
})
assert.equal(new Set(permutations.map(v => v.join(''))).size, 24)

function scenario(mapId: MapId, tick: number, seed: number) {
  let rng = seed
  function random() {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0
    return rng / 2 ** 32
  }
  const s = createState(seed, 'duel', 'C150', mapId, 4)
  s.tick = tick
  const size = bounds(tick), shape = getMap(mapId)
  const point = () => ({ x: (random() * 2 - 1) * size.x, y: (random() * 2 - 1) * size.y })
  const near = point(), spots: Vec[] = []
  for (const p of s.players) {
    for (let i = 0; ; i++) {
      assert.ok(i < 1000)
      const q = i < 50 ? { x: near.x + random() * 2.6 - 1.3, y: near.y + random() * 2.6 - 1.3 } : point()
      if (canStand(q, size, mapId) && spots.every(v => dist(v, q) >= c.radius * 2)) {
        spots.push(q)
        p.pos = p.blade.pos = q
        break
      }
    }
  }
  const packets = s.players.map((p, i): Input => {
    const target = [...spots].filter(q => q !== p.pos).sort((a, b) => dist(p.pos, a) - dist(p.pos, b))[0]!
    const dir = unit(sub(target, p.pos))
    p.face = p.blade.dir = dir
    p.vel = scale(dir, c.run)
    const kind = seed % 4 === 0 ? 'dash' : seed % 4 === 1 ? 'kick' :
      (['kick', 'slash', 'recall', 'out', 'back', 'dash', 'move'] as const)[Math.floor(random() * 7)]!
    if (kind === 'kick' || kind === 'recall') {
      p.blade = { phase: 'down', pos: spots[(i + 2) % 4]!, age: 0, dir }
      return { action: { kind, dir } }
    }
    if (kind === 'out' || kind === 'back') {
      const pos = add(target, dir, kind === 'out' ? -0.54 : 0.54)
      if (shape.pillars.every(q => dist(q, pos) > c.pillar + c.blade)) {
        p.blade = { phase: kind, pos, dir, age: 10 }
      }
      return { move: dir }
    }
    return kind === 'move' ? { move: dir } : { move: dir, action: { kind, dir } }
  })
  let control: string | undefined
  const counters = { overlap: 0, pushes: 0, parries: 0, deaths: 0, leaves: 0 }
  for (const [j, ids] of permutations.entries()) {
    const input: Partial<Record<Seat, Input>> = {}
    s.players.forEach((p, i) => {
      p.id = ids[i]!
      p.team = p.id.charCodeAt(0) - 64
      input[p.id] = packets[i]!
    })
    if (j % 2) s.players.reverse()
    const { state, events } = step(s, input, seed % 11 === 0 ? [ids[0]!] : [])
    if (j % 2) s.players.reverse()
    const actors = ids.map(id => {
      const { id: seat, team, ...body } = player(state, id)
      const local = events.filter(e => 'id' in e && e.id === id).map(e => ({ ...e, id: null }))
      return { body, path: state.paths[id], buffer: state.pending[id], local }
    })
    const outcome = JSON.stringify({ actors, reason: state.result?.reason,
      winner: state.result?.winner ? ids.indexOf(state.result.winner) : null })
    if (control !== undefined) {
      assert.equal(outcome, control, JSON.stringify({ mapId, tick, seed, ids }))
      continue
    }
    control = outcome
    for (const p of state.players) {
      if (p.dead) continue
      if (!p.dash) assert.ok(canStand(p.pos, size, mapId))
      for (const q of shape.pillars) assert.ok(dist(p.pos, q) >= c.pillar + c.radius - 1e-8)
      for (const q of state.players) if (p !== q && !q.dead) {
        counters.overlap = Math.max(counters.overlap, 2 * c.radius - dist(p.pos, q.pos))
      }
    }
    for (const e of events) {
      if (e.type === 'push') counters.pushes++
      if (e.type === 'parry') counters.parries++
      if (e.type === 'death') {
        counters.deaths++
        if (e.cause === 'leave') counters.leaves++
      }
    }
  }
  return counters
}

const cases = 128
const results = mapIds.flatMap(mapId => c.stages.map(({ tick }, i) => {
  const start = 65000 + i * 200
  const series = Array.from({ length: cases }, (_, n) => scenario(mapId, tick, start + n))
  const maxOverlap = Math.max(...series.map(s => s.overlap))
  const sum = (key: 'pushes' | 'parries' | 'deaths' | 'leaves') => series.reduce((total, s) => total + s[key], 0)
  return { mapId, tick, start, maxOverlap, pushes: sum('pushes'), parries: sum('parries'),
    deaths: sum('deaths'), leaves: sum('leaves') }
}))
const totals = { cases, stages: results.length, variants: permutations.length,
  steps: cases * results.length * permutations.length, overlap: Math.max(...results.map(r => r.maxOverlap)) }
console.log(totals)
assert.ok(totals.overlap < 1e-7)
if (process.argv.includes('--write')) {
  writeFileSync(new URL('../trials/maps/royale.json', import.meta.url), JSON.stringify({ totals, results }, null, 2) + '\n')
}
