import type { Event, Input, Seat, Snapshot } from './index.ts'

import { isMapId, type MapId } from './core/maps.ts'
import { isActor, levels, type ActorId, type Cast, type Level } from './roster.ts'

export const version = 4
// 同一條測試 WS 的明確離場。即使 ready 剛換局號，也只撤銷本連線擁有的席位。
export const leaveCode = 4100
// 伺服器明確撤銷這條連線的保席。只在清房、換綁及已失效的重接請求使用。
export const roomClosedCode = 4101
export const defaultMode: Mode = 'D+'
export type Setup = { mapId: MapId, seats: 2 | 4, humans: 1 | 2 | 3 | 4, level: Level }
export const defaultSetup: Readonly<Setup> = { mapId: 'harbor-1', seats: 2, humans: 2, level: 'normal' }
export const modes = { A: '原版 20 Hz', B: '高頻 60 Hz', C: '插值 20 Hz', D: '原版預測 20 Hz', 'D+': '改善版 20 Hz' } as const
export type Mode = keyof typeof modes
export const grace = 10_000
export type Packet = { type: 'input', match: string, seq: number, tick: number, input: Input }
export type Request =
  | { type: 'enter', password: string, room?: string, token?: string, setup?: Setup, actor?: ActorId }
  | { type: 'actor', match: string, actor: ActorId }
  | { type: 'map', match: string, mapId: MapId }
  | { type: 'leave', match: string }
  | { type: 'select', match: string, mode: Mode }
  | { type: 'ready', match: string, revision: number }
  | { type: 'sync', match: string }
  | { type: 'ping', at: number }
  | Packet
export type Update = {
  type: 'world', match: string, mode: Mode, revision: number, world: Snapshot, ack: number, tps: number, elapsed: number,
  setup: Setup, cast: Cast, finalCast?: Cast, graceMs: number, departed: Seat[],
  connected: Seat[], ready: Seat[], phase: 'lobby' | 'play' | 'end',
  forfeit: Seat | null, cursor: number, events: { id: number, event: Event }[]
}
export type Response =
  | { type: 'seat', room: string, seat: Seat, token: string }
  | { type: 'pong', at: number }
  | Update

export function encode(message: Request | Response) {
  return JSON.stringify({ v: version, ...message })
}

function object(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && !Array.isArray(x)
}
function only(x: object, keys: string[]) {
  return Object.keys(x).every(k => keys.includes(k))
}
function number(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x)
}
function vector(x: unknown, move = false) {
  if (!object(x) || !only(x, ['x','y']) || !number(x.x) || !number(x.y)) return false
  const n = Math.hypot(x.x, x.y)
  return n <= 1 + 1e-9 && (move || n >= 1e-9)
}
function valid(x: unknown) {
  if (!object(x) || !only(x, ['move','aim','action','cancel'])) return false
  if ('move' in x && !vector(x.move, true) || 'aim' in x && !vector(x.aim)) return false
  if ('cancel' in x && typeof x.cancel !== 'boolean') return false
  const a = x.action
  return !('action' in x) || (!x.cancel && object(a) && only(a, ['kind','dir']) &&
    typeof a.kind === 'string' && ['throw','recall','kick','dash','slash'].includes(a.kind) && vector(a.dir))
}

function validSetup(value: unknown): value is Setup {
  if (!object(value) || !only(value, ['mapId', 'seats', 'humans', 'level']) ||
      !isMapId(value.mapId) || typeof value.level !== 'string' || !Object.hasOwn(levels, value.level)) return false
  return value.seats === 2 ? value.humans === 2 :
    value.seats === 4 && number(value.humans) && [1, 2, 3, 4].includes(value.humans)
}

export function decode(raw: string): Request | null {
  let m: unknown
  try { m = JSON.parse(raw) } catch { return null }
  if (!object(m) || m.v !== version) return null
  const keys = (...rest: string[]) => only(m, ['v','type',...rest])
  switch (m.type) {
    case 'enter':
      if (!keys('password','room','token','setup','actor') || typeof m.password !== 'string' ||
          ('setup' in m && ('room' in m || !validSetup(m.setup))) ||
          ('actor' in m && ('token' in m || !isActor(m.actor))) ||
        ('room' in m && (typeof m.room !== 'string' || !/^[A-F0-9]{6}$/.test(m.room))) ||
        ('token' in m && (!m.room || typeof m.token !== 'string' || !/^[a-f0-9]{32}$/.test(m.token)))) return null
      break
    case 'actor':
      if (!keys('match','actor') || typeof m.match !== 'string' || !isActor(m.actor)) return null
      break
    case 'map':
      if (!keys('match','mapId') || typeof m.match !== 'string' || !isMapId(m.mapId)) return null
      break
    case 'leave':
      if (!keys('match') || typeof m.match !== 'string') return null
      break
    case 'ping':
      if (!keys('at') || !number(m.at)) return null
      break
    case 'select':
      if (!keys('match','mode') || typeof m.match !== 'string' ||
          typeof m.mode !== 'string' || !Object.hasOwn(modes,m.mode)) return null
      break
    case 'ready':
      if (!keys('match','revision') || typeof m.match !== 'string' || !Number.isSafeInteger(m.revision)) return null
      break
    case 'sync':
      if (!keys('match') || typeof m.match !== 'string') return null
      break
    case 'input':
      if (!keys('match','seq','tick','input') || typeof m.match !== 'string' ||
        !Number.isSafeInteger(m.seq) || !Number.isSafeInteger(m.tick) || !valid(m.input)) return null
      break
    default: return null
  }
  return m as Request
}
