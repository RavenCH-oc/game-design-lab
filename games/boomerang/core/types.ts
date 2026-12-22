import type { Start } from './config.ts'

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
export type Event =
  | { type: 'action', id: Seat, kind: Move }
  | { type: 'launch' | 'catch' | 'pickup' | 'recalled' | 'interrupt' | 'parry' | 'wall' | 'push', id: Seat }
  | { type: 'land', id: Seat, how: Landing }
  | { type: 'warning' | 'shrink', tick: number }
  | { type: 'death', id: Seat, cause: Cause }
  | { type: 'end', result: Result }
export type Snapshot = { tick: number, players: [Fighter, Fighter], result: Result | null }
export type View = { self: Seat, world: Snapshot }
export type Pending = { command: Command, until: number }
export type State = Snapshot & {
  seed: number, start: Start
  pending: Partial<Record<Seat, Pending>>
  paths: Record<Seat, Vec[]>
}
export type Replay = { version: string, seed: number, start: Start, frames: Frame[] }
export type Bot = (view: View) => Input
