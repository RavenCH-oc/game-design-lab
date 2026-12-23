import type { Fighter, Move, Vec } from '../index.ts'
import { dist, dot, length, scale, sub, unit, zero } from '../core/geometry.ts'
import type { Slot } from './bindings.ts'

export type TouchSettings = {
  sensitivity: 'low' | 'standard' | 'high'
  melee: 'press' | 'drag'
  dash: 'press' | 'drag'
}
export const touchDefaults: Readonly<TouchSettings> = { sensitivity: 'standard', melee: 'press', dash: 'drag' }
export type Drag = {
  id: number, slot: Slot, kind: Move, origin: Vec, delta: Vec, canceled: boolean,
  entered?: number, pressedAt: number
}
export type RecentMove = { dir: Vec, at: number }
type Invert = (v: Vec, delta: boolean) => Vec
export const slop = 10, neutral = 7, dwellMs = 180, recentMs = 160
const exponent = { low: 1.9, standard: 1.45, high: 1.1 }

export function skill(slot: Slot, phase: Fighter['blade']['phase']): Move | null {
  if (slot === 'dash') return 'dash'
  if (slot === 'melee') return phase === 'held' ? 'slash' : 'kick'
  return phase === 'held' ? 'throw' : phase === 'down' ? 'recall' : null
}

export function dwell(drag: Drag, now: number) {
  const progress = drag.entered === undefined ? 0 : Math.min(1, (now - drag.entered) / dwellMs)
  drag.canceled = progress === 1
  return progress
}

export function updateDrag(drag: Drag, point: Vec, cancel: { center: Vec, radius: number }, now: number) {
  drag.delta = sub(point, drag.origin)
  if (dist(point, cancel.center) <= cancel.radius) drag.entered ??= now
  else delete drag.entered
  return dwell(drag, now)
}

export function dashDirection(move: Vec, last: RecentMove | undefined, face: Vec, now: number) {
  if (length(move)) return unit(move)
  return last && now - last.at <= recentMs ? last.dir : face
}

export function aim(drag: Drag, invert: Invert, dash: Vec, enemy: Vec, face: Vec) {
  if (length(drag.delta) >= slop) return unit(invert(drag.delta, true))
  if (drag.slot === 'dash') return length(dash) ? unit(dash) : face
  return length(enemy) ? unit(enemy) : face
}

// 起步與回中採不同門檻。速度沿同一曲線回到零，滿速行程不因靈敏度改變。
export function stickVector(delta: Vec, radius: number, invert: Invert,
  sensitivity: TouchSettings['sensitivity'], moving: boolean) {
  const d = length(delta)
  if (d <= neutral || (!moving && d < slop)) return zero()
  const k = Math.min(1, (d - neutral) / (radius - neutral))
  return scale(unit(invert(delta, true)), k ** exponent[sensitivity])
}

// 召回僅遮掉原來那一指。回中後按一般門檻重啟，或直接轉向／再外推。
export function guardStick(anchor: Vec, delta: Vec) {
  const d = length(delta)
  if (d <= neutral) return zero()
  if (d < slop) return anchor
  const old = length(anchor)
  if (old <= neutral || d >= old + 14 ||
    (dist(delta, anchor) >= 14 && dot(unit(anchor), unit(delta)) <= Math.cos(Math.PI / 6))) return undefined
  return anchor
}

export function knob(delta: Vec, radius: number) {
  return scale(unit(delta), Math.min(length(delta), radius))
}
