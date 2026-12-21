import {
  CTF_CONFIG, isDirection, type Direction,
} from '../core/index.ts';
import { SHOT_DIRECTIONS, rangeInDirection, type Action as Phase3Action, type CtfConfig as Phase3Config,
  type Direction as ShotDirection, type GameEvent as Phase3Event, type GameState as Phase3State,
  type PublicGameState as Phase3PublicState, type Character } from '../../../research/phase3/dist/core/index.ts';
import type { Action as MobilityAction, Phase4Rules } from '../phase4/engine.ts';
import { contestConfig, type CollisionRules, type CtfConfig as ContestConfig, type GameEvent as ContestEvent,
  type Team } from '../phase41/engine.ts';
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
  GS: { label: 'GS · 單旗命中奪旗＋移射', range: 2, diagonal: true, safeFlags: true },
  GF: { label: 'GF · 柱子雙旗', range: 2, diagonal: true, safeFlags: true },
  GMF: { label: 'GMF · 柱子雙旗＋移動射擊', range: 2, diagonal: true, safeFlags: true },
  MC1: { label: 'MC1 · M ＋ 角色碰撞後短射', range: 2, diagonal: true, safeFlags: true },
  MC2: { label: 'MC2 · M ＋ 同格碰撞優先權', range: 2, diagonal: true, safeFlags: true },
  MC3: { label: 'MC3 · M ＋ 搶地面旗優先權', range: 2, diagonal: true, safeFlags: true },
} as const;

export type RulesId = keyof typeof PLAYTEST_RULES;
export type { ShotDirection };
export type Action = Phase3Action | Extract<MobilityAction, { type: 'moveShoot' }>;
export type CtfConfig = Phase3Config & Pick<ContestConfig, 'moveShoot' | 'contest'>;
export type GameEvent = { flagId?: 'F1' | 'F2' } & ((Phase3Event & { moveShoot?: true }) | Extract<ContestEvent, { type: 'collisionPriorityUsed' }>);
export type PublicGameState = Omit<Phase3PublicState, 'characters'> & {
  characters: Array<Character & { moveShootCooling?: boolean }>;
  collisionPriority?: Team;
  flagId?: 'F1';
  second?: Pick<Phase3PublicState, 'flag' | 'lastFlagSpawn' | 'flagIdleRounds'> & { flagId: 'F2' };
};
export type GameState = PublicGameState & { secondRng?: number } & Pick<Phase3State, 'seed' | 'rngState'>;
export type Bot = (view: { state: PublicGameState; selfId: string }) => Action;
export type { GameMap } from '../../../research/phase3/dist/core/index.ts';
export { step as shotStep } from '../../../research/phase3/dist/core/index.ts';

export const DEFAULT_PLAYTEST_RULES = 'GS';
export const supportsThrow = (rules: RulesId): boolean => rules === 'T' || rules === 'TW';
export const supportsWalls = (rules: RulesId): boolean => rules === 'W' || rules === 'TW';
export const phase3Rules = (rules: RulesId): boolean => supportsWalls(rules) || supportsThrow(rules);
export const collisionRules = (rules: RulesId): rules is CollisionRules => rules === 'MC1' || rules === 'MC2' || rules === 'MC3';
export const supportsMoveShoot = (rules: RulesId): boolean => rules === 'M' || rules === 'GM' || rules === 'GS' || rules === 'GMF' || collisionRules(rules);
export const phase4Rules = (rules: RulesId): rules is Phase4Rules => rules === 'G' || rules === 'M' || rules === 'GM';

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
  if (collisionRules(rules)) return contestConfig(rules, config);
  if ((rules === 'GF' || rules === 'GMF') &&
      (config.contest === 'emptyCell' || config.contest === 'groundFlag')) return config;
  delete config.contest;
  return config;
}

export { rangeInDirection };
