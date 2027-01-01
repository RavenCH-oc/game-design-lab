import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { arenaVersion, settings as c } from '../core/config.ts'
import { createState, snapshot, step } from '../core/engine.ts'
import { add, bounds, crossesVoid, dist, dot, preview, scale, slide, sub, unit, wall } from '../core/geometry.ts'
import { getMap, mapIds, type MapId } from '../core/maps.ts'
import { canPickUp, canStand, nearestStand, recoveryPath } from '../core/recovery.ts'
import type { Vec } from '../core/types.ts'

// 精查整段軌跡，與遊戲使用的首接觸時間公式分開檢查最近距離。
function checkSegment(a: Vec, b: Vec, radius: number, mapId: MapId) {
  const delta = sub(b, a)
  for (const pillar of getMap(mapId).pillars) {
    const t = dot(sub(pillar, a), delta) / (dot(delta, delta) || 1)
    const nearest = add(a, delta, Math.max(0, Math.min(1, t)))
    assert.ok(dist(pillar, nearest) >= radius + c.pillar - 1e-8)
  }
}

function recovery(mapId: MapId, tick: number) {
  const size = bounds(tick), shape = getMap(mapId)
  let checks = 0, returns = 0, detours = 0
  function probe(pos: Vec) {
    if (shape.pillars.some(p => dist(pos, p) < c.pillar + c.blade - 1e-9)) return
    checks++
    const nearest = nearestStand(pos, size, mapId)
    const path = recoveryPath(pos, size, mapId)
    assert.ok(canStand(nearest, size, mapId))
    assert.equal(!!path, dist(pos, nearest) > c.shoreReach + 1e-9)
    assert.ok(canPickUp(nearest, path?.at(-1) ?? pos, arenaVersion, mapId))
    if (!path) return
    returns++
    if (path.length > 2) detours++
    assert.ok(dist(nearest, path.at(-1)!) < 1e-9)
    for (let i = 1; i < path.length; i++) checkSegment(path[i - 1]!, path[i]!, c.blade, mapId)
  }
  for (let i = -66; i <= 66; i++) for (let j = -54; j <= 54; j++) probe({ x: i / 4, y: j / 4 })
  for (const p of shape.pillars) for (let i = 0; i < 128; i++) {
    const a = Math.PI * i / 64
    probe(add(p, { x: Math.cos(a), y: Math.sin(a) }, c.pillar + c.blade))
  }
  return { checks, returns, detours }
}

function trials(mapId: MapId, tick: number, seed: number) {
  let rng = seed
  function random() {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0
    return rng / 2 ** 32
  }
  const size = bounds(tick)
  const positions = [-1.8, 0, 1.8].flatMap(x => [-1.35, 1.35].map(y => ({ x, y })))
  const outcomes = { safe: 0, fix: 0, fall: 0, collapse: 0 }
  let maxError = 0, slides = 0, kicks = 0, kickFalls = 0, pushes = 0
  for (let i = 0; i < 600; i++) {
    const pos = { x: (2 * random() - 1) * size.x, y: (2 * random() - 1) * size.y }
    const angle = 2 * Math.PI * random(), dir = { x: Math.cos(angle), y: Math.sin(angle) }
    if (!canStand(pos, size, mapId)) continue
    const expected = preview(pos, dir, tick, mapId)
    // 靜止靶遠離全段路徑且能活到最後一圈，避免把推擠誤判為預覽錯誤。
    const target = positions.find(q => expected.path.every(p => dist(p, q) > 1.1))
    assert.ok(target && canStand(target, bounds(tick + c.duration), mapId))
    let s = createState(seed, 'duel', 'C150', mapId)
    s.tick = tick
    s.players[0].pos = pos
    s.players[1].pos = target
    for (let j = 0; j < c.duration && !s.result; j++) {
      s = step(s, j ? {} : { A: { action: { kind: 'dash', dir } } }).state
    }
    if (!!s.result !== (expected.how === 'fall')) {
      throw Error(JSON.stringify({ mapId, seed, tick, i, pos, dir, target, expected, end: snapshot(s) }))
    }
    assert.ok(!s.result || (s.result.winner === 'B' && ['fall', 'collapse'].includes(s.result.reason)))
    const error = dist(s.players[0].pos, expected.pos)
    assert.ok(error <= 1e-8)
    maxError = Math.max(maxError, error)
    outcomes[s.result?.reason === 'collapse' ? 'collapse' : expected.how]++
    let start = pos
    const sweep = slide(start, scale(dir, c.dash), mapId)
    if (sweep.length > 1) slides++
    for (const p of sweep) {
      checkSegment(start, p, c.radius, mapId)
      start = p
    }
    const victim = add(pos, dir, 0.95)
    if (!canStand(victim, size, mapId) || wall(pos, sub(victim, pos), 0, mapId).time < 1) continue
    const setup = createState(seed, 'duel', 'C150', mapId)
    setup.tick = tick
    const [a, b] = setup.players
    a.pos = pos
    b.pos = victim
    a.blade.phase = 'down'
    let fall = false
    start = victim
    for (const end of slide(start, scale(unit(sub(victim, pos)), c.force), mapId)) {
      if (crossesVoid(start, end, size, mapId)) fall = true
      start = end
    }
    const kicked = step(setup, { A: { action: { kind: 'kick', dir } } })
    assert.ok(kicked.events.some(e => e.type === 'push' && e.id === 'A'))
    assert.equal(kicked.state.result?.reason === 'kick', fall)
    kicks++
    if (fall) kickFalls++
    b.pos = add(pos, dir, 2 * c.radius)
    if (!canStand(b.pos, size, mapId) || crossesVoid(pos, b.pos, size, mapId)) continue
    a.vel = scale(dir, c.run)
    b.vel = scale(dir, -c.run)
    const pair = step(setup, { A: { move: dir }, B: { move: scale(dir, -1) } }).state.players
    assert.ok(dist(pair[0].pos, pair[1].pos) >= 2 * c.radius - 1e-7)
    for (const p of pair) checkSegment(p.pos, p.pos, c.radius, mapId)
    pushes++
  }
  return { seed, outcomes, slides, kicks, kickFalls, pushes, maxError }
}

const rows = mapIds.flatMap(mapId => c.stages.map(({ tick }, i) => ({
  mapId, tick, recovery: recovery(mapId, tick), movement: trials(mapId, tick, 62000 + i),
  crossing: tick ? trials(mapId, tick - c.duration / 2, 62010 + i) : null,
})))
const all = rows.flatMap(row => row.crossing ? [row.movement, row.crossing] : [row.movement])
const totals = {
  recovery: rows.reduce((n, row) => n + row.recovery.checks, 0),
  detours: rows.reduce((n, row) => n + row.recovery.detours, 0),
  dashes: all.reduce((n, row) => n + Object.values(row.outcomes).reduce((x, y) => x + y), 0),
  maxError: Math.max(...all.map(r => r.maxError)),
  slides: all.reduce((n, row) => n + row.slides, 0),
  kicks: all.reduce((n, row) => n + row.kicks, 0),
  kickFalls: all.reduce((n, row) => n + row.kickFalls, 0),
  pushes: all.reduce((n, row) => n + row.pushes, 0),
}
console.log(totals)
if (process.argv.includes('--write')) {
  writeFileSync(new URL('../trials/maps/physics.json', import.meta.url), JSON.stringify({ totals, rows }, null, 2) + '\n')
}
