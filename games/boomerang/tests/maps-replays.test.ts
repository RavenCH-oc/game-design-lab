import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { arenaVersion } from '../core/config.ts'
import { replay } from '../core/engine.ts'
import { mapIds } from '../core/maps.ts'
import type { Frame, Replay, Result, Seat } from '../core/types.ts'

type Sample = Omit<Extract<Replay, { version: typeof arenaVersion }>, 'frames'> & {
  ticks: number, result: Result, changes: [number, Frame][]
}

const read = (path: string) => readFileSync(new URL('../trials/maps/' + path, import.meta.url), 'utf8')
const { samples } = JSON.parse(read('validate.json')) as { samples: Record<string, string> }
const [header, ...lines] = read('validate.csv').trim().split(/\r?\n/)
const keys = header!.split(',')
const rows = lines.map(line => {
  const values = line.split(',')
  if (values.length !== keys.length) throw Error('地圖保留組欄位數錯誤')
  return Object.fromEntries(keys.map((key, i) => [key, values[i]!]))
})

it('保留組五圖共用相同的種子、換席、對手和策略，按計畫選出首場及最早反例', () => {
  const lineup = (mapId: string) => rows.filter(row => row.mapId === mapId)
    .map(({ seats, seed, rotation, modes, strategies }) => ({ seats, seed, rotation, modes, strategies }))
  const control = lineup('island-3')
  expect(control.filter(r => r.seats === '2')).toHaveLength(128)
  expect(control.filter(r => r.seats === '4')).toHaveLength(32)
  for (const id of mapIds) {
    expect(lineup(id)).toEqual(control)
    for (const seats of [2, 4]) expect(samples[id + '-' + seats]).toBeDefined()
  }
  const planned = new Map<string, typeof rows[number]>()
  for (const row of rows) {
    const tags = [row.mapId + '-' + row.seats]
    if (Number(row.freeFalls)) tags.push('free-fall')
    if (Number(row.kickFalls)) tags.push('kick')
    if (row.reason === 'time') tags.push('timeout')
    if (row.reason === 'double') tags.push(row.seats === '4' ? 'wipe' : 'double')
    for (const tag of tags) if (!planned.has(tag)) planned.set(tag, row)
  }
  expect(Object.keys(samples).sort()).toEqual([...planned.keys()].sort())
  for (const [tag, row] of planned) {
    const sample: Sample = JSON.parse(read('replays/' + samples[tag] + '.json'))
    expect(sample).toMatchObject({ version: arenaVersion, seed: Number(row.seed), mapId: row.mapId,
      seats: Number(row.seats), ticks: Number(row.ticks), brake: 'C150', start: 'duel' })
  }
})

it.each([...new Set(Object.values(samples))])('重播 %s，逐席核對攻擊起點、死因、終局刻與勝負', name => {
  const { changes, ticks, result, ...header }: Sample = JSON.parse(read('replays/' + name + '.json'))
  expect(changes[0]?.[0]).toBe(0)
  const frames: Frame[] = []
  for (const [i, [start, frame]] of changes.entries()) {
    const end = changes[i + 1]?.[0] ?? ticks
    if (!Number.isInteger(start) || start !== frames.length || start >= end || end > ticks) throw Error('操作區段錯誤')
    while (frames.length < end) frames.push(frame)
  }
  const { state, events } = replay({ ...header, frames })
  expect(state.tick).toBe(ticks)
  expect(state.result).toEqual(result)
  expect(events.at(-1)?.at(-1)).toEqual({ type: 'end', result })
  const attacks = new Map<Seat, number>(), deaths: string[] = []
  for (const [i, batch] of events.entries()) for (const event of batch) {
    if (event.type === 'action' && event.kind !== 'dash' && event.kind !== 'recall' && !attacks.has(event.id)) {
      attacks.set(event.id, i + 1)
    }
    if (event.type === 'death') deaths.push([i + 1, event.id, event.cause, event.fallKind].filter(Boolean).join(':'))
  }
  expect(rows).toContainEqual(expect.objectContaining({ mapId: state.mapId, seed: String(state.seed),
    ticks: String(ticks), winner: result.winner ?? 'draw', reason: result.reason,
    deaths: deaths.join('|'), attacksAt: state.players.map(p => attacks.get(p.id) ?? 0).join('|') }))
})
