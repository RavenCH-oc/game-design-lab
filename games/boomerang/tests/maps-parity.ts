// 只在本機執行。從已知基底讀取舊版純核心，不切換分支、不修改工作區中的原始檔。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import * as current from '../core/engine.ts'
import type { Brake, Start } from '../core/config.ts'
import type { Event, Frame, Input, Move, State } from '../core/types.ts'

const base = '7d385d2216d4f9069f7fadf8c584d6346847a24e'
const cache = new Map<string, string>()
function moduleURL(name: string): string {
  assert.ok(['engine', 'actions', 'geometry', 'combat', 'recovery', 'config'].includes(name))
  const hit = cache.get(name)
  if (hit) return hit
  const raw = execFileSync('git', ['show', base + ':games/boomerang/core/' + name + '.ts'],
    { cwd: new URL('../../../', import.meta.url), encoding: 'utf8' })
  const source = stripTypeScriptTypes(raw).replace(/from '\.\/(\w+)\.ts'/g,
    (_, key: string) => "from '" + moduleURL(key) + "'")
  const url = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
  cache.set(name, url)
  return url
}
const control = await import(moduleURL('engine')) as typeof current
const starts: Start[] = ['duel', 'throw', 'block', 'dash']
const brakes: Brake[] = ['A48', 'B90', 'C150']
const moves: Move[] = ['throw', 'throw', 'slash', 'kick', 'recall', 'dash']
const firstSeed = 71000, count = 16

function run(version: 'island-1' | 'island-2' | 'island-3', brake: Brake, start: Start, seed: number) {
  let rng = seed
  function roll(n: number) {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0
    return Math.floor(n * rng / 2 ** 32)
  }
  let old = control.createState(seed, start, brake)
  let next = current.createState(seed, start, brake)
  old.version = next.version = version
  let mapped = version === 'island-3' ? current.createState(seed, start, brake, version) : undefined
  function packet(s: State, sign: number): Input {
    if (seed === firstSeed) return {}
    const moving = roll(3), dir = { x: sign * (2 + roll(6)), y: roll(7) - 3 }
    const kind = moves[roll(moves.length)]!
    return {
      aim: dir, move: moving ? { x: sign * (roll(3) ? 1 : -1), y: roll(5) - 2 } : undefined,
      action: !s.tick || roll(11) === 0 ? { kind, dir } : undefined, cancel: roll(71) === 0,
    }
  }
  const frames: Frame[] = [], history: Event[][] = []
  let events = 0
  while (!old.result && old.tick < 2700) {
    const inputs = { A: packet(old, 1), B: packet(old, -1) }
    const a = control.step(old, inputs), b = current.step(next, inputs)
    assert.deepEqual(b, a)
    if (mapped) {
      const m = current.step(mapped, inputs)
      const { mapId, ...state } = m.state
      assert.equal(mapId, 'island-3')
      assert.deepEqual({ ...m, state: { ...state, version } }, a)
      mapped = m.state
    }
    old = a.state
    next = b.state
    events += b.events.length
    frames.push(b.frame)
    history.push(a.events)
  }
  assert.ok(old.result)
  assert.deepEqual(current.recordReplay(next, frames), control.recordReplay(old, frames))
  // 序列化可能把負零轉為零，兩側都走同一條 JSON 路徑後核對每刻事件和終局。
  const roundTrip = (value: unknown) => JSON.parse(JSON.stringify(value))
  const restored = current.replay(roundTrip(control.recordReplay(old, frames)))
  assert.deepEqual(roundTrip(restored), roundTrip({ state: old, events: history }))
  if (mapped) {
    const copy = current.replay(roundTrip(current.recordReplay(mapped, frames)))
    assert.deepEqual(roundTrip(copy), roundTrip({ state: mapped, events: history }))
  }
  return { tick: next.tick, events, reason: old.result.reason }
}

const rows = []
for (const version of ['island-1', 'island-2', 'island-3'] as const) {
  for (const brake of brakes) for (const start of starts) {
    if (version === 'island-1' && brake !== 'A48') continue
    const games = Array.from({ length: count }, (_, i) => run(version, brake, start, i + firstSeed))
    rows.push({ version, brake, start, games })
  }
}
const games = rows.flatMap(r => r.games)
const totals = { games: games.length, ticks: games.reduce((n, g) => n + g.tick, 0),
  events: games.reduce((n, g) => n + g.events, 0) }
console.log({ base, firstSeed, count, totals })
if (process.argv.includes('--write')) {
  const out = new URL('../trials/maps/parity.json', import.meta.url)
  writeFileSync(out, JSON.stringify({ base, firstSeed, count, totals, rows }) + '\n')
}
