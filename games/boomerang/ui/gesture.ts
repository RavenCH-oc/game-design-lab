import type { Fighter, Move, Vec } from '../index.ts'
import { dist, length, scale, sub, unit, zero } from '../core/geometry.ts'
import type { Slot } from './bindings.ts'

export type Drag = { id: number, slot: Slot, kind: Move, origin: Vec, delta: Vec, canceled: boolean }
type Invert = (v: Vec, delta: boolean) => Vec
export const slop = 10

export function skill(slot: Slot, phase: Fighter['blade']['phase']): Move | null {
  if (slot === 'dash') return 'dash'
  if (slot === 'melee') return phase === 'held' ? 'slash' : 'kick'
  return phase === 'held' ? 'throw' : phase === 'down' ? 'recall' : null
}

export function updateDrag(drag: Drag, point: Vec, cancel: { center: Vec, radius: number }) {
  drag.delta = sub(point, drag.origin)
  drag.canceled = dist(point, cancel.center) <= cancel.radius
}

export function aim(drag: Drag, invert: Invert, move: Vec, enemy: Vec, face: Vec) {
  if (length(drag.delta) >= slop) return unit(invert(drag.delta, true))
  if (drag.slot === 'dash' && length(move)) return unit(move)
  return length(enemy) ? unit(enemy) : face
}

export function stickVector(delta: Vec, radius: number, invert: Invert) {
  const k = Math.min(1, length(delta) / radius)
  return k < 0.13 ? zero() : scale(unit(invert(delta, true)), k)
}
export function knob(delta: Vec, radius: number) {
  return scale(unit(delta), Math.min(length(delta), radius))
}
