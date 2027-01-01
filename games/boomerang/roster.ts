import type { Seat } from './core/types.ts'

// 造型只由房間和呈現層使用，核心與 AI 都沒有角色加成。
export const actors = {
  pip: { name: '皮普', title: '長耳飛行員' },
  bolt: { name: '鉚釘', title: '圓甲騎士' },
  ember: { name: '焰尾', title: '披風火獸' },
} as const
export type ActorId = keyof typeof actors
export const actorIds = Object.keys(actors) as ActorId[]
export const seatIds = ['A', 'B', 'C', 'D'] as const
export const colors = { A: '#39ffe0', B: '#ff7266', C: '#ffc346', D: '#b196ff' }
export type Cast = Record<Seat, ActorId>
export function isActor(value: unknown): value is ActorId {
  return typeof value === 'string' && Object.hasOwn(actors, value)
}
export function lineup(first: ActorId = 'pip'): Cast {
  const index = actorIds.indexOf(first)
  return { A: first, B: actorIds[(index + 1) % 3]!, C: actorIds[(index + 2) % 3]!, D: first }
}
export const levels = { easy: '簡單', normal: '普通', hard: '困難', master: '大師' } as const
export type Level = keyof typeof levels
