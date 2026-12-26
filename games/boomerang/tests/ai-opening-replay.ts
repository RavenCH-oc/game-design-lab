// 由單行原始資料重建同圖、同種子的兩種開場，不必先重跑整批。
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { levels } from '../ai/profiles.ts'
import { createState, type Mode } from '../index.ts'
import { candidate } from './ai-opening-bot.ts'
import { openGroup } from './ai-opening-report.ts'
import type { OpeningInfo, Row } from './ai-opening.ts'
import { simulate, verify } from './maps-roster.ts'

export function seatsFor(row: Row) {
  const initial = createState(row.seed, 'duel', 'C150', row.map, 4)
  const strategies = row.strategies.split('|').map(Number)
  return initial.players.map(({ id }, i) => {
    const strategy = strategies[i]!
    let mode: Mode
    if (row.role === 'mixed') {
      const order = levels.findIndex((_, k) =>
        strategy === (Math.imul(row.serial, 2654435761) + Math.imul(k + 1, 2246822519)) >>> 0)
      assert.ok(order >= 0)
      mode = levels[order]!
    } else {
      assert.ok(row.mode === 'easy' || row.mode === 'normal')
      mode = id === row.seat && row.role !== 'same' ? row.role : row.mode
    }
    return { strategy, mode }
  })
}

export function rebuild(row: Row, info: OpeningInfo) {
  const initial = createState(row.seed, 'duel', 'C150', row.map, 4)
  const lineup = info.plan.plans[row.label]!
  const entries = seatsFor(row)
  let out = 0, attack = 0, first = 0, quiet = 0, wait = 0
  const game = simulate(initial, entries, (before, events) => {
    quiet++
    for (const e of events) {
      if (e.type === 'death' && e.id === row.seat) out = before.tick + 1
      if (e.type === 'action' && e.kind !== 'recall' && e.kind !== 'dash') {
        if (e.id === row.seat) attack ||= before.tick + 1
        first ||= before.tick + 1
        quiet = 0
      }
    }
    wait = Math.max(wait, quiet)
  }, (seed, mode) => candidate(seed, mode, mode === 'easy' || mode === 'normal' ? lineup[mode] : 'base'))
  const { result, state } = game
  assert.equal(result.winner ?? 'draw', row.winner)
  assert.equal(result.reason, row.reason)
  assert.equal(state.tick, row.ticks)
  assert.deepEqual({ out, attack, first, wait }, { out: row.out, attack: row.attack, first: row.first, wait: row.wait })
  return verify(game)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [group, label, mode, role, map, serial, seat] = process.argv.slice(2)
  const { rows, info } = openGroup(group ?? '')
  const folder = new URL('../trials/ai/opening/dist/', import.meta.url)
  for (const name of ['base', label]) {
    const row = rows.find(r => r.label === name && r.mode === mode && r.role === role && r.map === map &&
      String(r.serial) === serial && r.seat === seat)
    assert.ok(row, '請依序指定已保存的組別、方案、難度、對手、地圖、序號與焦點席')
    const record = rebuild(row, info)
    const filename = [info.key, row.label, row.mode, row.role, row.map, row.serial, row.seat].join('-') + '.json'
    mkdirSync(folder, { recursive: true })
    writeFileSync(new URL(filename, folder), JSON.stringify(record) + '\n')
    console.log(filename, { first: row.first, attack: row.attack, out: row.out, cause: row.cause,
      wait: row.wait, ticks: row.ticks, winner: row.winner })
  }
}
