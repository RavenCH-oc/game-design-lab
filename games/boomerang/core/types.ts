import type { Brake, gameInfo, island2Version, legacyVersion, Start } from './config.ts'

export type Vec = { x: number, y: number }
export type Seat = 'A' | 'B'
export type Move = 'throw' | 'recall' | 'slash' | 'kick' | 'dash'
export type Command = { kind: Move, dir: Vec }
export type Input = { move?: Vec, aim?: Vec, action?: Command, cancel?: boolean }
export type Frame = Record<Seat, Input>
export type Blade = {
  phase: 'held' | 'out' | 'hover' | 'back' | 'down'
  pos: Vec
  dir: Vec
  age: number
}
export type Fighter = {
  id: Seat, team: number, pos: Vec, vel: Vec, face: Vec
  blade: Blade
  stance: { kind: Exclude<Move, 'dash'>, dir: Vec, left: number } | null
  dash: { dir: Vec, left: number } | null
  cooldown: number, recovery: number
}
export type Cause = 'out' | 'back' | 'slash' | 'kick' | 'fall' | 'collapse'
export type Death = { id: Seat, cause: Cause }
export type Result = { winner: Seat | null, reason: Cause | 'double' | 'time', deaths: Death[] }
export type Landing = 'safe' | 'fix' | 'fall'
export type RecallStop = 'move' | 'cancel' | 'body' | 'kick' | 'pickup'
export type RecallReject = 'moving' | 'occupied' | 'unavailable' | 'expired' | 'canceled'
export type FallKind = 'walk' | 'dash' | 'body'
export type Event =
  | { type: 'action', id: Seat, kind: Move }
  | { type: 'launch' | 'catch' | 'pickup' | 'recalled' | 'parry' | 'wall' | 'push', id: Seat }
  | { type: 'interrupt', id: Seat, reason?: RecallStop }
  | { type: 'recallRejected', id: Seat, reason: RecallReject }
  | { type: 'shore', id: Seat, path: Vec[] }
  | { type: 'land', id: Seat, how: Landing }
  | { type: 'warning' | 'shrink', tick: number }
  | { type: 'death', id: Seat, cause: Cause, fallKind?: FallKind }
  | { type: 'end', result: Result }
export type Snapshot = { tick: number, brake: Brake, players: [Fighter, Fighter], result: Result | null }
export type View = { self: Seat, world: Snapshot }
export type Pending = { command: Command, until: number }
export type State = Snapshot & {
  seed: number, start: Start, version: typeof gameInfo.version | typeof island2Version | typeof legacyVersion
  pending: Partial<Record<Seat, Pending>>
  paths: Record<Seat, Vec[]>
}
export type Replay = { seed: number, start: Start, frames: Frame[] } & (
  { version: typeof gameInfo.version | typeof island2Version, brake: Brake } | { version: typeof legacyVersion, brake?: never }
)
export type Bot = (view: View) => Input
