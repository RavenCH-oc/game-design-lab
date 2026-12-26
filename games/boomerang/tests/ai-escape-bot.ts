import { createBot, type Mode } from '../bot.ts'
import { profiles } from '../ai/profiles.ts'
import { tacticalBot, type Navigation } from '../ai/tactics.ts'
import { candidate, type Variant } from './ai-opening-bot.ts'

export const navigation = {
  base: undefined,
  segment: { segment: true, corner: false },
  corner: { segment: false, corner: true },
  route: { segment: true, corner: true },
} as const satisfies Record<string, Navigation | undefined>
export type Route = keyof typeof navigation

// 未指定尋路方案時仍呼叫原工廠。普通開場與尋路相互獨立，簡單一律保留原走法，舊例診斷除外。
export function experiment(seed: number, mode: Mode, route: Route, opening: Variant = 'base') {
  const options = navigation[route]
  const raw = !options || mode === 'fixed' || mode === 'sparring' || mode === 'still'
    ? createBot(seed, mode) : tacticalBot(seed, mode, profiles[mode], options)
  return candidate(seed, mode, opening, raw)
}
