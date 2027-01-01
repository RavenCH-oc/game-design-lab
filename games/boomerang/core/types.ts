import type { seriesVersion, Variant } from './series.ts'
import type { DuelTrial, flightVersion } from './contact.ts'
import type { arenaVersion, Brake, gameInfo, island2Version, legacyVersion, Start } from './config.ts'
import type { FieldId, MapId } from './maps.ts'
import type { HitRule, NewTerrainId, OriginalTerrainId, TerrainId, terrainVersion, terrainVersion2 } from './terrain.ts'

export type Vec = { x: number, y: number }
export type DuelSeat = 'A' | 'B'
export type Seat = DuelSeat | 'C' | 'D'
export type Move = 'throw' | 'recall' | 'slash' | 'kick' | 'dash'
export type Command = { kind: Move, dir: Vec }
export type Input = { move?: Vec, aim?: Vec, action?: Command, cancel?: boolean }
// 折返不帶方向，僅限單機逐刻紀錄。v4 仍使用原 Input。
export type LocalInput = Input & { turn?: true }
// leaving 只由權威房間交給 step 第三參數。一般輸入不能代替其他席離開。
export type Frame = Record<DuelSeat, LocalInput> & { C?: Input, D?: Input, leaving?: Seat[] }
export type Blade = {
  phase: 'held' | 'out' | 'hover' | 'back' | 'down'
  pos: Vec
  dir: Vec
  age: number
  turnAt?: number
  // 僅四人命中返程。回程已觸發一次傷害，仍可格擋、撞牆或接住。
  harmless?: true
}
export type Fighter = {
  id: Seat, team: number, pos: Vec, vel: Vec, face: Vec
  dead?: Cause
  blade: Blade
  stance: { kind: Exclude<Move, 'dash'>, dir: Vec, left: number, spent?: true } | null
  dash: { dir: Vec, left: number } | null
  cooldown: number, recovery: number
}
export type Cause = 'out' | 'back' | 'slash' | 'kick' | 'fall' | 'collapse' | 'leave'
export type Death = { id: Seat, cause: Cause }
export type Result = { winner: Seat | null, reason: Cause | 'double' | 'time', deaths: Death[] }
export type Landing = 'safe' | 'fix' | 'fall'
export type RecallStop = 'move' | 'cancel' | 'body' | 'kick' | 'pickup'
export type RecallReject = 'moving' | 'occupied' | 'unavailable' | 'expired' | 'canceled'
export type FallKind = 'walk' | 'dash' | 'body'
export type Impact = { type: 'impact', id: Seat, phase: 'out' | 'back', targets: Seat[] }
export type Event =
  | Impact
  | { type: 'turn', id: Seat }
  | { type: 'action', id: Seat, kind: Move }
  | { type: 'launch' | 'catch' | 'pickup' | 'recalled' | 'parry' | 'wall' | 'push', id: Seat }
  | { type: 'interrupt', id: Seat, reason?: RecallStop }
  | { type: 'recallRejected', id: Seat, reason: RecallReject }
  | { type: 'shore', id: Seat, path: Vec[] }
  | { type: 'land', id: Seat, how: Landing }
  | { type: 'warning' | 'shrink', tick: number }
  | { type: 'death', id: Seat, cause: Cause, fallKind?: FallKind }
  | { type: 'end', result: Result }
export type Snapshot = {
  series?: Variant
  trial?: DuelTrial
  hitRule?: HitRule
  tick: number, brake: Brake, mapId?: FieldId, players: [Fighter, Fighter, ...Fighter[]], result: Result | null
}
export type View = { self: Seat, world: Snapshot }
export type Pending = { command: Command, until: number }
export type State = Snapshot & {
  seed: number, start: Start, version: typeof gameInfo.version | typeof island2Version | typeof legacyVersion | typeof arenaVersion | typeof flightVersion | typeof seriesVersion | typeof terrainVersion | typeof terrainVersion2
  pending: Partial<Record<Seat, Pending>>
  paths: Record<DuelSeat, Vec[]> & { C?: Vec[], D?: Vec[] }
}
type TerrainDuel = { seats:2, series:'S2', trial:{ radius:0.58, tactics:'original' }, hitRule?:never }
type TerrainRoyale = { seats:4, series?:never, trial?:never }
type TerrainReplay = { start:'duel', brake:'C150' } & (
  { version:typeof terrainVersion, mapId:OriginalTerrainId } & (TerrainDuel | TerrainRoyale & { hitRule?:never }) |
  { version:typeof terrainVersion2 } & (
    { mapId:NewTerrainId } & (TerrainDuel | TerrainRoyale & { hitRule:'drop' }) |
    { mapId:TerrainId, hitRule:'return' } & TerrainRoyale
  )
)
export type Replay = { seed: number, start: Start, frames: Frame[] } & (
  TerrainReplay |
  { version: typeof seriesVersion, series: Variant, trial: DuelTrial, brake: 'C150', mapId: MapId, seats: 2 } |
  { version: typeof flightVersion, trial: DuelTrial, brake: Brake, mapId: MapId, seats: 2 } |
  { version: typeof arenaVersion, brake: Brake, mapId: MapId, seats: 2 | 4 } |
  { version: typeof gameInfo.version | typeof island2Version, brake: Brake, mapId?: never, seats?: never } |
  { version: typeof legacyVersion, brake?: never, mapId?: never, seats?: never }
)
export type Bot = (view: View) => Input
