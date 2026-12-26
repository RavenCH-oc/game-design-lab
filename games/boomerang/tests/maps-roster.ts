import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { levels } from '../ai/profiles.ts'
import { createBot, type Mode } from '../bot.ts'
import { canStart } from '../core/actions.ts'
import { limit } from '../core/config.ts'
import { recordReplay, replay, step, view } from '../core/engine.ts'
import { length } from '../core/geometry.ts'
import type { Bot, Event, Frame, Input, Seat, State } from '../core/types.ts'

// 每組再循環四次，六組合起來覆蓋四檔的全部 24 個排列。
const permutations = [[1, 2, 3], [2, 1, 3], [1, 3, 2], [3, 2, 1], [2, 3, 1], [3, 1, 2]]
export function mixed(n: number) {
  return [0, ...permutations[n % permutations.length]!].map(k => levels[k]!)
}

// 各圖共用同一批策略亂數，換邊時跟著 AI 走。遊戲種子不進 bot。
export function roster(strategy: number, modes: readonly Mode[], series: number, rotation: number) {
  let rng = (strategy + Math.imul(series, 2654435761)) >>> 0
  const entries = modes.map(mode => {
    rng = (Math.imul(1664525, rng) + 1013904223) >>> 0
    return { mode, strategy: rng }
  })
  return entries.slice(rotation).concat(entries.slice(0, rotation))
}

export function simulate(initial: State, entries: ReturnType<typeof roster>,
  observe?: (s: State, events: Event[]) => void, factory: (seed: number, mode: Mode) => Bot = createBot) {
  const bots = entries.map(({ mode, strategy }) => factory(strategy, mode))
  const frames: Frame[] = [], history: Event[][] = []
  let s = initial
  while (!s.result && s.tick < limit) {
    const packet: Partial<Record<Seat, Input>> = {}
    for (const [i, p] of s.players.entries()) {
      if (p.dead) continue
      const input = bots[i]!(view(s, p.id))
      if (input.move) assert.ok(length(input.move) <= 1 + 1e-9)
      if (input.aim) assert.ok(length(input.aim) > 1e-9 && length(input.aim) <= 1 + 1e-9)
      if (input.action) {
        const command = input.action
        assert.ok(canStart(p, command.kind) && length(command.dir) > 1e-9 && length(command.dir) <= 1 + 1e-9)
        assert.ok(command.kind !== 'recall' || !input.move || !length(input.move))
      }
      packet[p.id] = input
    }
    const n = step(s, packet)
    observe?.(s, n.events)
    frames.push(n.frame)
    history.push(n.events)
    s = n.state
  }
  assert.ok(s.result && s.tick <= limit)
  return { state: s, result: s.result, frames, history }
}

export function verify({ state, frames, history }: ReturnType<typeof simulate>) {
  const recorded = recordReplay(state, frames)
  const restored = replay(JSON.parse(JSON.stringify(recorded)))
  assert.equal(JSON.stringify(restored.state), JSON.stringify(state))
  assert.equal(JSON.stringify(restored.events), JSON.stringify(history))
  return recorded
}

export function saveRows<T extends Record<string, number | string>>(name: string, rows: T[], data: unknown) {
  const folder = new URL('../trials/maps/', import.meta.url)
  const columns = Object.keys(rows[0]!)
  const csv = [columns.join(','), ...rows.map(r => columns.map(k => r[k]).join(','))].join('\n') + '\n'
  const csvFile = new URL(name + '.csv', folder), jsonFile = new URL(name + '.json', folder)
  if (process.argv.includes('--check')) {
    assert.ok(readFileSync(csvFile, 'utf8').replaceAll('\r\n', '\n') === csv, name + ' 逐局紀錄和重跑結果不符')
    assert.deepEqual(JSON.parse(readFileSync(jsonFile, 'utf8')), JSON.parse(JSON.stringify(data)))
    console.log(name + ' 逐局紀錄及摘要一致')
  } else if (process.argv.includes('--write')) {
    writeFileSync(csvFile, csv)
    writeFileSync(jsonFile, JSON.stringify(data, null, 2) + '\n')
  }
}
