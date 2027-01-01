import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { profiles } from '../ai/profiles.ts'
import { tacticalBot } from '../ai/tactics.ts'
import { createBot, type Mode } from '../bot.ts'
import { arenaVersion, settings as c } from '../core/config.ts'
import { createState, step } from '../core/engine.ts'
import { bounds, dist, scale, unit } from '../core/geometry.ts'
import { mapIds, type MapId } from '../core/maps.ts'
import { canStand } from '../core/recovery.ts'
import type { Seat } from '../core/types.ts'
import { mixed, roster, saveRows, simulate } from './maps-roster.ts'

// 只改合成試局的起始狀態。對戰中不換配置，重播使用相同的初始化函式。
const layouts = {
  original: { x: 6.5, y: 4 }, wider: { x: 6.5, y: 4.65 }, cover: { x: 4.35, y: 4 },
  combined: { x: 4.35, y: 4.65 }, balanced: { x: 5.15, y: 4.65 },
}
type Layout = keyof typeof layouts
const schemes = {
  explore: { base: 68000, strategy: 0x053f5b18, n: 8 },
  opening: { base: 68000, strategy: 0x053f5b18, n: 8 },
  validate: { base: 98000, strategy: 0xf0e879d6, n: 12 },
}
const tests = ['mixed', 'normal', 'idle'] as const
const suite = process.argv[2] as keyof typeof schemes
if (!Object.hasOwn(schemes, suite)) throw Error('請選擇 explore、opening 或 validate')
const plan = schemes[suite], dir = new URL('../trials/maps/', import.meta.url)
const start = performance.now()

// 凍結出生點試驗使用的普通策略，僅在 opening 量測後續試探時間調整。
function spawnBot(seed: number, mode: Mode) {
  return mode === 'normal' && suite !== 'opening' ?
    tacticalBot(seed, mode, { ...profiles.normal, royaleScout: 45 }) : createBot(seed, mode)
}

function spawn(layout: Layout, mapId: MapId, seed: number) {
  const s = createState(seed, 'duel', 'C150', mapId, 4)
  const { x, y } = layouts[layout], size = bounds(0)
  for (const p of s.players) {
    p.pos = p.blade.pos = { x: Math.sign(p.pos.x) * x, y: Math.sign(p.pos.y) * y }
    p.face = p.blade.dir = unit(scale(p.pos, -1))
    assert.ok(canStand(p.pos, size, mapId))
    assert.ok(Math.min(size.x - x, size.y - y) >= 1.3)
  }
  for (const p of s.players) for (const q of s.players) {
    if (p !== q) assert.ok(dist(p.pos, q.pos) > c.range + c.radius + c.blade)
  }
  return s
}

function trial(layout: Layout, mapId: MapId, group: typeof tests[number], n: number, rotation: number) {
  const series = tests.indexOf(group) * 100 + n, seed = plan.base + series
  const modes = group === 'mixed' ? mixed(n) :
    [group === 'idle' ? 'still' : 'normal', 'normal', 'normal', 'normal'] as const
  const setup = roster(plan.strategy, modes, series, rotation)
  const initial = spawn(layout, mapId, seed)
  const idle = initial.players.find((_, i) => setup[i]!.mode === 'still')?.id
  const attacked = new Set<Seat>()
  let first = 0, idleOut = 0, falls = 0, kickFalls = 0, contested = 0
  const { state: s, result, history, frames } = simulate(initial, setup, (before, events) => {
    for (const e of events) {
      if (e.type === 'action' && e.kind !== 'recall' && e.kind !== 'dash') attacked.add(e.id)
      if (e.type === 'parry' || e.type === 'push') contested = 1
      if (e.type !== 'death') continue
      first ||= before.tick + 1
      if (e.id === idle) idleOut = before.tick + 1
      if (e.fallKind === 'walk' || e.fallKind === 'dash') falls++
      if (e.cause === 'kick') kickFalls++
    }
  }, spawnBot)
  let again = spawn(layout, mapId, seed)
  for (const [i, frame] of frames.entries()) {
    const next = step(again, frame)
    assert.deepEqual(history[i], next.events)
    again = next.state
  }
  assert.deepEqual(again, s)
  const silent = s.players.flatMap((p, i) => attacked.has(p.id) ? [] : [setup[i]!.mode])
  return { layout, mapId, group, seed, rotation, ticks: s.tick, first,
    idleTicks: idle ? idleOut || s.tick : 0, idleSurvived: +(!!idle && !idleOut),
    count: attacked.size, silent: silent.join('|'), winner: result.winner ?? 'draw',
    reason: result.reason, falls, kickFalls, contested }
}

type Row = ReturnType<typeof trial>
const rows: Row[] = []
const choices: Layout[] = suite === 'opening' ? ['original'] : suite === 'explore' ? Object.keys(layouts) as Layout[] :
  ['original', ...JSON.parse(readFileSync(new URL('spawns-explore.json', dir), 'utf8')).selected]
if (suite === 'validate' && choices.length < 2) throw Error('沒有符合探索門檻的候選')
for (const layout of choices) for (const mapId of mapIds) {
  for (const group of tests) for (let n = 0; n < plan.n; n++) {
    for (let rotation = 0; rotation < 4; rotation++) rows.push(trial(layout, mapId, group, n, rotation))
  }
  assert.ok(performance.now() - start < 30 * 60_000)
}

function summary(layout: Layout, scope: MapId | 'all') {
  const batch = rows.filter(r => r.layout === layout && (scope === 'all' || r.mapId === scope))
  const mixed = batch.filter(r => r.group === 'mixed')
  const normal = batch.filter(r => r.group === 'normal')
  const idle = batch.filter(r => r.group === 'idle')
  function p50(sample: Row[], key: 'idleTicks' | 'first' | 'ticks') {
    return sample.map(row => row[key]).sort((x, y) => x - y)[Math.ceil(sample.length / 2) - 1]!
  }
  return { scope, layout, n: mixed.length, mixedAll: mixed.filter(r => r.count === 4).length,
    mixedEasySilent: mixed.filter(r => r.silent.includes('easy')).length, mixedFirst: p50(mixed, 'first'),
    normalAll: normal.filter(r => r.count === 4).length, normalWipes: normal.filter(r => r.reason === 'double').length,
    normalFirst: p50(normal, 'first'), normalEnd: p50(normal, 'ticks'), idleMedian: p50(idle, 'idleTicks'),
    idleSurvived: idle.filter(r => r.idleSurvived).length, times: batch.filter(r => r.reason === 'time').length,
    falls: batch.reduce((total, row) => total + row.falls, 0) }
}

const groups = (['all', ...mapIds] as const).map(scope => {
  const control = summary('original', scope)
  const options = choices.slice(1).map(layout => {
    const result = summary(layout, scope), n = result.n
    const pass = result.mixedAll - control.mixedAll >= 0.125 * n &&
      result.normalWipes - control.normalWipes <= 0.05 * n &&
      result.idleMedian >= Math.max(126, control.idleMedian - 15) && !result.times && result.falls <= 0.01 * n * 3
    return { ...result, pass }
  })
  const top = options.filter(r => r.pass).sort((a, b) => b.mixedAll - a.mixedAll || b.idleMedian - a.idleMedian)[0]
  return { scope, control, options, best: top?.layout ?? null }
})
const focus = groups.filter(g => g.scope === 'all' || g.scope === 'aurora-1')
const selected = [...new Set(focus.flatMap(g => g.best ? [g.best] : []))]
console.table(focus.flatMap(g => [g.control, ...g.options]))
console.log({ suite, games: rows.length, ms: performance.now() - start, selected })
saveRows('spawns-' + suite, rows, { version: arenaVersion, suite, plan, layouts, groups, selected })
