import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import type { Difficulty, MapId, Mode, Seat } from '../index.ts'

export const aiRoot = new URL('../trials/ai/', import.meta.url)

// 僅讀本研究固定欄位的合成資料。欄值無逗號、引號及換行。
function load<T>(suite: string) {
  const file = new URL('data/' + suite + '.csv.gz', aiRoot)
  const [head, ...lines] = gunzipSync(readFileSync(file)).toString('utf8').trim().split(/\r?\n/)
  const keys = head!.split(',')
  return lines.map(line => {
    const values = line.split(',')
    if (values.length !== keys.length) throw Error('欄位數量不符')
    return Object.fromEntries(values.map((v, i) => [keys[i]!, v && Number.isFinite(+v) ? +v : v])) as T
  })
}

export type StudySeat = {
  game: number, serial: number, map: MapId, seat: Seat, round: number, mode: Mode, seed: number,
  opponent: Mode | 'ffa', result: 'W' | 'D' | 'L', reason: string, death: string, fall: string, duration: number,
  attacks: string, repeat: number, active: number, lead: number, quiet: number, mismatch: number, illegal: number,
  throw: number, slash: number, kick: number, dash: number, parry: number, recall: number, recalled: number,
  pickup: number, push: number, catch: number, wall: number,
}
export type PressureGame = {
  mode: Difficulty, scenario: 'still' | 'fixed' | 'duel' | 'watch' | 'royale', map: MapId, serial: number,
  focus: Seat, first: number, down: number, out: number, ticks: number, fall: number, result: 'W' | 'D' | 'L',
  reason: string, illegal: number,
}
export const readStudy = (suite: 'confirm' | 'recheck' | 'refine' | 'validate' | 'mix') => load<StudySeat>(suite)
export const readPressure = () => load<PressureGame>('pressure-confirm')
