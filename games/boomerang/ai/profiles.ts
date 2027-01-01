export const levels = ['easy', 'normal', 'hard', 'master'] as const
export type Difficulty = typeof levels[number]

export type Profile = {
  spacing?: boolean, flightSight?: number,
  interval: number, delay: number, horizon: number, directions: number,
  range: number, aimError: number, lead: number, throwChance: number,
  parry: number, dodge: number, punish: number, bait: number, dash: number,
  pace: number, scout: number, royaleScout?: number, stagger: boolean, patience: number,
}

// 每次觀察後等 delay 刻才採用計畫。horizon 與 directions 固定搜尋量，不讀計時器。
export const profiles: Record<Difficulty, Profile> = {
  easy: {
    interval: 16, delay: 9, horizon: 22, directions: 8,
    range: 5.4, aimError: 0.25, lead: 0.15, throwChance: 0.5,
    parry: 0.08, dodge: 0.12, punish: 0, bait: 0, dash: 0.05, pace: 0.57, scout: 75, stagger: true, patience: 0,
  },
  normal: {
    interval: 10, delay: 5, horizon: 18, directions: 12,
    range: 6.1, aimError: 0.13, lead: 0.48, throwChance: 0.53,
    parry: 0.4, dodge: 0.6, punish: 0.4, bait: 0.15, dash: 0.35, pace: 0.8, scout: 45, royaleScout: 69,
    stagger: false, patience: 0,
  },
  hard: {
    interval: 6, delay: 3, horizon: 17, directions: 16,
    range: 6.4, aimError: 0.075, lead: 0.61, throwChance: 0.32,
    parry: 0.74, dodge: 0.87, punish: 0.8, bait: 0.55, dash: 0.65, pace: 0.94, scout: 20, stagger: false, patience: 54,
  },
  master: {
    interval: 3, delay: 1, horizon: 18, directions: 20,
    range: 6.6, aimError: 0.025, lead: 0.74, throwChance: 0.14,
    parry: 1, dodge: 1, punish: 1, bait: 1, dash: 1, pace: 1, scout: 0, stagger: false, patience: 72,
  },
}

// 僅單機試驗使用。觀察後沿用前一計畫到延遲結束，移動方向在下次計畫前不改。
export const duelProfiles: Record<'hard'|'master',Profile> = {
  hard: { ...profiles.hard, interval:7, delay:3, horizon:16, directions:12, dodge:0.8, parry:0.65, flightSight:11 },
  master: { ...profiles.master, interval:5, delay:2, horizon:15, directions:14, dodge:0.95,
    parry:0.87, spacing:true },
}
