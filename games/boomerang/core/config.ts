export const gameInfo = {
  id: 'boomerang', name: '迴旋鏢亂鬥', version: 'island-3', seats: 2,
  hz: 60, seconds: 45, bot: 'sparring',
} as const

export const legacyVersion = 'island-1'
export const island2Version = 'island-2'
// 使用指定地圖或四人混戰時，回放另記 mapId 和 seats。雙人戰鬥數值仍依 island-3。
export const arenaVersion = 'arena-1'
export const legacyPickup = 0.64
export const brakes = { A48: 48, B90: 90, C150: 150 } as const
export type Brake = keyof typeof brakes
export const defaultBrake: Brake = 'C150'
export function isBrake(value: unknown): value is Brake {
  return typeof value === 'string' && Object.hasOwn(brakes, value)
}

export const settings = {
  radius: 0.36, run: 5, acceleration: 36, brake: brakes[defaultBrake],
  blade: 0.13, launch: 13.5, range: 7.2, outgoing: 48, windup: 9, hover: 9,
  returnBase: 4, returnAccel: 28, returnMax: 16, groundPickup: 0.85, shoreReach: 0.64, recall: 42,
  dash: 3, duration: 12, cooldown: 150, grace: 0.10, chain: 4,
  arc: 65 * Math.PI / 180, slash: 1.45, block: 1.1, kick: 1.3, force: 1.9,
  slashTicks: 7, kickTicks: 6, recovery: 27, bufferMs: 120,
  warning: 120,
  stages: [
    { tick: 0, x: 9, y: 6 }, { tick: 1200, x: 7.5, y: 5 },
    { tick: 1800, x: 6, y: 3.8 }, { tick: 2280, x: 4.5, y: 2.7 },
    { tick: 2520, x: 2.8, y: 1.8 },
  ],
  pillars: [{ x: -3.45, y: 0 }, { x: 3.45, y: 0 }],
  pillar: 0.95,
  holes: [
    { left: -1.05, right: 1.05, top: -4.5, bottom: -1.9 },
    { left: -1.05, right: 1.05, top: 1.9, bottom: 4.5 },
  ],
  starts: {
    duel: { x: 6.5, y: 0 }, throw: { x: 2.9, y: -1.35 },
    block: { x: 2, y: 0 }, dash: { x: 1.55, y: 3 },
  },
  royaleStart: { x: 6.5, y: 4 },
} as const
export const limit = gameInfo.hz * gameInfo.seconds
export const buffer = Math.floor(settings.bufferMs * gameInfo.hz / 1000)
export type Start = keyof typeof settings.starts
