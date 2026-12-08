import {
  CTF_CONFIG, isDirection, type Direction,
} from '../core/index.ts';
import { SHOT_DIRECTIONS, rangeInDirection, type Action as Phase3Action, type CtfConfig as Phase3Config,
  type Direction as ShotDirection, type GameEvent as Phase3Event, type GameState as Phase3State,
  type PublicGameState as Phase3PublicState, type Character } from '../../../research/phase3/dist/core/index.ts';
import type { Action as MobilityAction, Phase4Rules } from '../phase4/engine.ts';
export { throwLanding } from '../../../research/phase3/mechanics.ts';

export const PLAYTEST_RULES = {
  A: { label: 'A · 原版 v0.8', range: 3, diagonal: false, safeFlags: false },
  CP: { label: 'C+P · 四向射擊、改良旗點', range: 2, diagonal: false, safeFlags: true },
  EP: { label: 'E+P · 八向射擊、改良旗點', range: 2, diagonal: true, safeFlags: true },
  W: { label: 'W · E+P ＋ 可破壞牆壁', range: 2, diagonal: true, safeFlags: true },
  T: { label: 'T · E+P ＋ 旗子投擲（實驗性）', range: 2, diagonal: true, safeFlags: true },
  TW: { label: 'TW · E+P ＋ 投擲與破牆（實驗性）', range: 2, diagonal: true, safeFlags: true },
  G: { label: 'G · E+P ＋ 單格柱子', range: 2, diagonal: true, safeFlags: true },
  M: { label: 'M · E+P ＋ 移動射擊', range: 2, diagonal: true, safeFlags: true },
  GM: { label: 'GM · 單格柱子 ＋ 移動射擊', range: 2, diagonal: true, safeFlags: true },
} as const;

export type RulesId = keyof typeof PLAYTEST_RULES;
export type { ShotDirection };
export type Action = Phase3Action | Extract<MobilityAction, { type: 'moveShoot' }>;
export type CtfConfig = Phase3Config & { moveShoot?: boolean };
export type GameEvent = Phase3Event & { moveShoot?: true };
export type PublicGameState = Omit<Phase3PublicState, 'characters'> & { characters: Array<Character & { moveShootCooling?: boolean }> };
export type GameState = PublicGameState & Pick<Phase3State, 'seed' | 'rngState'>;
export type Bot = (view: { state: PublicGameState; selfId: string }) => Action;
export type { GameMap } from '../../../research/phase3/dist/core/index.ts';
export { step as shotStep } from '../../../research/phase3/dist/core/index.ts';

export const DEFAULT_PLAYTEST_RULES = 'W';
export const supportsThrow = (rules: RulesId): boolean => rules === 'T' || rules === 'TW';
export const supportsWalls = (rules: RulesId): boolean => rules === 'W' || rules === 'TW';
export const phase3Rules = (rules: RulesId): boolean => supportsWalls(rules) || supportsThrow(rules);
export const supportsMoveShoot = (rules: RulesId): boolean => rules === 'M' || rules === 'GM';
export const phase4Rules = (rules: RulesId): rules is Phase4Rules => rules === 'G' || supportsMoveShoot(rules);

export function isRulesId(value: unknown): value is RulesId {
  return typeof value === 'string' && Object.hasOwn(PLAYTEST_RULES, value);
}

export function isShotDirection(value: unknown): value is ShotDirection {
  return SHOT_DIRECTIONS.some((direction) => direction === value);
}

export function shotDirections(rules: RulesId): readonly ShotDirection[] {
  return PLAYTEST_RULES[rules].diagonal ? SHOT_DIRECTIONS : SHOT_DIRECTIONS.filter(isDirection);
}

export function isMoveDirection(direction: unknown): direction is Direction {
  return isDirection(direction);
}

export function roomConfig(rules: RulesId, base: CtfConfig = CTF_CONFIG): CtfConfig {
  const config = structuredClone(base);
  if (rules !== 'A') config.shootRange = PLAYTEST_RULES[rules].range;
  if (supportsThrow(rules)) config.throwFlag = true;
  else delete config.throwFlag;
  if (supportsMoveShoot(rules)) config.moveShoot = true;
  else delete config.moveShoot;
  return config;
}

export { rangeInDirection };
