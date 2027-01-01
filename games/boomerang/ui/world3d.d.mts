import type { Snapshot, Event } from '../core/types.ts'
import type { Cast } from '../roster.ts'
import type { Camera } from './projection.ts'
import type { Options } from './arena.ts'

export type Detail = 'low' | 'high'
export type SceneFrame = {
  camera: Camera, size: { w: number, h: number }, view: Snapshot,
  options: Options, cast: Cast, now: number, effects: boolean
}
export interface Stage {
  draw: (frame: SceneFrame) => void
  react: (view: Snapshot, events: Event[], now: number) => void
  reset: () => void
  dispose: () => void
}
export declare function createStage(canvas: HTMLCanvasElement, detail: Detail): Stage
