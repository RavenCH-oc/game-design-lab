import { hasSeriesFields } from './series.ts'
import { add, dist, dot, sub, sweep } from './geometry.ts'
import type { Seat, Vec } from './types.ts'

export const flightVersion = 'flight-1'
export const radii = { A:0.49, B:0.58, C:0.64 } as const
export type DuelTrial = { radius: typeof radii[keyof typeof radii], tactics:'original'|'commit' }
export function isTrial(value: unknown): value is DuelTrial {
  const v = value as DuelTrial
  return !!v && typeof v === 'object' && !hasSeriesFields(v) &&
    !Object.hasOwn(v,'hitRule') && !Object.hasOwn(v,'harmless') &&
    Object.hasOwn(v,'radius') && Object.hasOwn(v,'tactics') &&
    Object.values(radii).includes(v.radius) && (v.tactics === 'original' || v.tactics === 'commit')
}

export type Passage = {
  owner: Seat, phase:'out'|'back'|'hover', reason:'wall'|'parry'|'catch'|'hit'|'clear'|'hover',
  blade: Vec, center: Vec, radius: number, distance: number, fraction: number, until: number
}

// 只替新距離補判實際相切。舊版、接回、牆及格擋沿用原 sweep 的浮點行為。
export function damageTime(from: Vec, delta: Vec, target: Vec, radius: number) {
  const time = sweep(from,delta,target,radius)
  if (time !== Infinity || radius === radii.A) return time
  const speed2 = dot(delta,delta)
  if (!speed2) return Infinity
  const t = dot(sub(target,from),delta)/speed2
  return t >= 0 && t <= 1 && dist(add(from,delta,t),target) <= radius + 8*Number.EPSILON ? t : Infinity
}

// 取實際可達線段的最近點。兩者同時內插，不能用推擠後位置或牆後延伸線。
export function passage(owner: Seat, phase: Passage['phase'], reason: Passage['reason'],
  from: Vec, delta: Vec, target: Vec, motion: Vec, radius: number, until: number): Passage {
  const relative = sub(delta,motion), speed2 = dot(relative,relative)
  const fraction = speed2 ? Math.max(0,Math.min(until,dot(sub(target,from),relative)/speed2)) : 0
  const blade = add(from,delta,fraction), center = add(target,motion,fraction)
  return { owner, phase, reason, blade, center, radius, distance:dist(blade,center), fraction, until }
}
