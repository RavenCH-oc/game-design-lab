import {
  CTF_CONFIG, isDirection, type Direction,
} from '../core/index.ts';
import { SHOT_DIRECTIONS, rangeInDirection, type CtfConfig, type Action, type Direction as ShotDirection } from '../../../research/phase3/dist/core/index.ts';
export { throwLanding } from '../../../research/phase3/mechanics.ts';

export const PLAYTEST_RULES = {
  A: { label: 'A · 原版 v0.8', range: 3, diagonal: false, safeFlags: false },
  CP: { label: 'C+P · 四向射擊、改良旗點', range: 2, diagonal: false, safeFlags: true },
  EP: { label: 'E+P · 八向射擊、改良旗點', range: 2, diagonal: true, safeFlags: true },
  W: { label: 'W · E+P ＋ 可破壞牆壁', range: 2, diagonal: true, safeFlags: true },
  T: { label: 'T · E+P ＋ 旗子投擲（實驗性）', range: 2, diagonal: true, safeFlags: true },
  TW: { label: 'TW · E+P ＋ 投擲與破牆（實驗性）', range: 2, diagonal: true, safeFlags: true },
} as const;

export type RulesId = keyof typeof PLAYTEST_RULES;
export type { Action, CtfConfig, ShotDirection };
export type { Bot, GameEvent, GameMap, GameState, PublicGameState } from '../../../research/phase3/dist/core/index.ts';
export { step as shotStep } from '../../../research/phase3/dist/core/index.ts';

export const DEFAULT_PLAYTEST_RULES = 'W';
export const supportsThrow = (rules: RulesId): boolean => rules === 'T' || rules === 'TW';
export const supportsWalls = (rules: RulesId): boolean => rules === 'W' || rules === 'TW';
export const phase3Rules = (rules: RulesId): boolean => supportsWalls(rules) || supportsThrow(rules);

export function isRulesId(value: unknown): value is RulesId {
  return typeof value === 'string' && Object.hasOwn(PLAYTEST_RULES, value);
}

export function isShotDirection(value: unknown): value is ShotDirection {
  return SHOT_DIRECTIONS.some((direction) => direction === value);
}

export function shotDirections(rules: RulesId): readonly ShotDirection[] {
  return PLAYTEST_RULES[rules].diagonal ? SHOT_DIRECTIONS : SHOT_DIRECTIONS.filter(isDirection);
}

export function isMoveDirection(direction: ShotDirection): direction is Direction {
  return isDirection(direction);
}

export function roomConfig(rules: RulesId, base: CtfConfig = CTF_CONFIG): CtfConfig {
  const config = structuredClone(base);
  if (rules !== 'A') config.shootRange = PLAYTEST_RULES[rules].range;
  if (supportsThrow(rules)) config.throwFlag = true;
  else delete config.throwFlag;
  return config;
}

export { rangeInDirection };
