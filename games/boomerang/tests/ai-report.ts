// 從已保存的原始列重算保留組摘要，也能用單一局號逐刻重建反例。
import { strict as assert } from 'node:assert'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createBot, createState, gameInfo, mapIds, player, preview, recordReplay, replay, settings, step, view,
  type Event, type Frame, type Input, type Seat } from '../index.ts'
import { levels } from '../ai/profiles.ts'
import { dist } from '../core/geometry.ts'
import { aiRoot, readPressure, readStudy, type StudySeat } from './ai-records.ts'

const seats = readStudy('confirm')
const duels = seats.filter(r => r.opponent !== 'ffa')
const royale = seats.filter(r => r.opponent === 'ffa')
const modes = [...levels, 'sparring'] as const
const count = (rows: StudySeat[], result: StudySeat['result']) => rows.filter(r => r.result === result).length
const score = (rows: StudySeat[]) => Math.round(1000 * (count(rows, 'W') + count(rows, 'D') / 2) / rows.length) / 10
const seconds = (ticks: number) => Math.round(ticks * 100 / gameInfo.hz) / 100
const q = (values: number[], p: number) => values.sort((a, b) => a - b)[Math.ceil(values.length * p) - 1]!

function pair(rows: StudySeat[]) {
  const seeds = [...new Set(rows.map(r => r.serial))]
  const a = rows.filter(r => r.round === 0), b = rows.filter(r => r.round === 1)
  assert.equal(a.length, 60)
  assert.ok(a.every((r, i) => r.seed === b[i]?.seed && r.map === b[i]?.map && r.seat !== b[i]?.seat))
  return { mode: rows[0]!.mode, opponent: rows[0]!.opponent,
    W: count(rows, 'W'), D: count(rows, 'D'), L: count(rows, 'L'), score: score(rows),
    median: seconds(q(rows.map(r => r.duration), 0.5)), quiet95: seconds(q(rows.map(r => r.quiet), 0.95)),
    changed: a.filter((r, i) => r.result !== b[i]!.result).length,
    seedsAbove50: seeds.filter(s => score(rows.filter(r => r.serial === s)) > 50).length,
    perMap: mapIds.map(id => score(rows.filter(r => r.map === id))).join(' / ') }
}

function summary() {
  assert.equal(duels.length, 2400)
  assert.equal(royale.length, 960)
  assert.ok(seats.every(r => !r.mismatch && !r.illegal))
  console.table(modes.flatMap((a, i) => modes.slice(0, i).map(b =>
    pair(duels.filter(r => r.mode === a && r.opponent === b)))))
  console.table(modes.map(mode => {
    const rows = duels.filter(r => r.mode === mode)
    const other = (r: StudySeat) => duels.find(o => o.game === r.game && o.seat !== r.seat)!
    const first = rows.filter(r => r.active && !other(r).active)
    const second = rows.filter(r => !r.active && other(r).active)
    const direct = first.filter(r => {
      const cause = other(r).death
      const kind = cause === 'out' || cause === 'back' ? 't' : cause === 'slash' ? 's' : cause === 'kick' ? 'k' : ''
      return kind && r.attacks[0] === kind && r.attacks.lastIndexOf(kind) === 0
    })
    return { mode, first: first.length, W: count(first, 'W'), D: count(first, 'D'), L: count(first, 'L'),
      direct: direct.length, simultaneous: rows.filter(r => r.active && other(r).active).length,
      second: second.length, counterWins: count(second, 'W'), noAttack: rows.filter(r => !r.attacks).length,
      variety: rows.filter(r => new Set(r.attacks).size > 1).length, maxRepeat: Math.max(...rows.map(r => r.repeat)) }
  }))
  console.table(modes.map(mode => {
    const rows = duels.filter(r => r.mode === mode)
    const totals = (['throw', 'slash', 'kick', 'dash', 'parry', 'pickup', 'recalled', 'recall'] as const)
      .map(key => [key, rows.reduce((sum, r) => sum + r[key], 0)])
    return { mode, ...Object.fromEntries(totals) }
  }))
  console.table(levels.map(mode => {
    const rows = royale.filter(r => r.mode === mode)
    return { mode, winner: count(rows, 'W'), noWinner: count(rows, 'D'), attacked: rows.filter(r => r.attacks).length,
      began: rows.filter(r => r.active).length, beganAndWon: count(rows.filter(r => r.active), 'W') }
  }))
  const pressure = readPressure()
  assert.equal(pressure.length, 1680)
  assert.ok(!pressure.some(r => r.illegal))
  console.table(levels.map(mode => {
    const rows = pressure.filter(r => r.mode === mode)
    const survive = (scenario: 'still' | 'watch', p: number) =>
      seconds(q(rows.filter(r => r.scenario === scenario).map(r => r.out || r.ticks), p))
    const end = (scenario: 'duel' | 'royale') =>
      seconds(q(rows.filter(r => r.scenario === scenario).map(r => r.ticks), 0.5))
    return { mode, still10: survive('still', 0.1), still50: survive('still', 0.5),
      watch10: survive('watch', 0.1), watch50: survive('watch', 0.5),
      fixedWins: rows.filter(r => r.scenario === 'fixed' && r.result === 'W').length,
      duel: end('duel'), royale: end('royale'),
      allOut: rows.filter(r => r.scenario === 'royale' && r.reason === 'double').length }
  }))
  const watch = pressure.filter(r => r.scenario === 'watch')
  console.table(mapIds.map(map => {
    const matches = royale.filter(r => r.map === map && r.seat === 'A')
    const n = (mode: string) => watch.filter(r => r.map === map && r.mode === mode && (r.out || r.ticks) < 126).length
    return { map, played: matches.length,
      allAttacked: matches.filter(r => royale.every(o => o.game !== r.game || o.attacks)).length,
      easyUnder126: n('easy'), normalUnder126: n('normal') }
  }))
}

function inspect(game: number) {
  const rows = seats.filter(r => r.game === game)
  assert.ok(rows.length === 2 || rows.length === 4, '局號須在 1–1440')
  const bots = rows.map(r => createBot(r.seed, r.mode))
  let s = createState(42, 'duel', 'C150', rows[0]!.map, rows.length)
  const frames: Frame[] = [], events: Event[][] = []
  console.table(rows.map(({ seat, mode, map, serial, seed, result, death, attacks }) =>
    ({ seat, mode, map, serial, seed, result, death, attacks })))
  while (!s.result) {
    const inputs: Partial<Record<Seat, Input>> = {}
    for (const [i, { seat }] of rows.entries()) {
      const p = player(s, seat)
      if (p.dead) continue
      const input = bots[i]!(view(s, seat))
      inputs[seat] = input
      if (input.action?.kind === 'dash') {
        console.log(s.tick + 1, seat, '衝刺預覽', preview(p.pos, input.action.dir, s.tick, s.mapId).how)
      }
    }
    const next = step(s, inputs)
    s = next.state
    for (const p of s.players) if (p.dash) {
      const gap = Math.min(...s.players.filter(o => o !== p && !o.dead).map(o => dist(p.pos, o.pos)))
      if (gap < settings.radius * 2 + 1e-6) console.log(s.tick, p.id, '衝刺途中與其他席接觸', gap)
    }
    if (next.events.length) console.log(s.tick, JSON.stringify(next.events))
    frames.push(next.frame)
    events.push(next.events)
  }
  assert.equal(s.tick, rows[0]!.duration)
  assert.equal(s.result.reason, rows[0]!.reason)
  assert.equal(s.result.winner, rows.find(r => r.result === 'W')?.seat ?? null)
  const record = recordReplay(s, frames)
  const checked = replay(JSON.parse(JSON.stringify(record)))
  assert.equal(JSON.stringify(checked.events), JSON.stringify(events))
  assert.equal(JSON.stringify(checked.state), JSON.stringify(s))
  const dir = new URL('dist/cases/', aiRoot)
  mkdirSync(dir, { recursive: true })
  writeFileSync(new URL(game + '.json', dir), JSON.stringify(record) + '\n')
}

function compare() {
  for (const suite of ['confirm', 'pressure-confirm', 'recheck', 'opener', 'response', 'follow']) {
    const expected = gunzipSync(readFileSync(new URL('data/' + suite + '.csv.gz', aiRoot)))
    const actual = readFileSync(new URL('dist/' + suite + '/matches.csv', aiRoot))
    assert.ok(actual.equals(expected), suite + ' 的逐列記錄與保存版不符')
    console.log(suite, '原始資料一致')
  }
}

if (process.argv[2] === '--check') compare()
else if (process.argv[2]) inspect(Number(process.argv[2]))
else summary()
