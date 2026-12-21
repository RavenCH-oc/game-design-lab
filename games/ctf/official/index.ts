// game-room 唯一對外入口。每局的完整狀態、種子與策略實例留在伺服器。
import { isDeepStrictEqual } from 'node:util';
import { CTF_CONFIG, type CtfConfig } from './core/config.ts';
import { initialState } from './core/state.ts';
import { settle } from './core/resolve.ts';
import { shootRangeOf } from './core/shootRange.ts';
import type { Action, ActionMap, Bot, Character, GameResult, GameState, PublicGameState, ResolveOutput } from './core/types.ts';
import { isDifficulty, type Difficulty } from './metadata.ts';
import { productionBot } from './bots/index.ts';
import { legalActions as enumerate } from './bots/actions.ts';

export type * from './core/types.ts';
export type { CtfConfig, MapGenerationConfig, BotChances } from './core/config.ts';
export { getCharacterView, toPublicState } from './core/state.ts';
export { isValidSeed } from './core/random.ts';
export { gameInfo, difficulties, isDifficulty, type Difficulty } from './metadata.ts';
export { verifyReplay, replayVersion, type MatchReplay, type ReplayRound, type ReplaySummary } from './replay.ts';

export function getConfig(): CtfConfig {
  return structuredClone(CTF_CONFIG);
}

export function createInitialState(seed: number): GameState {
  return initialState(CTF_CONFIG, seed);
}

export function resolveRound(state: GameState, actions: ActionMap): ResolveOutput {
  return settle(state, actions, CTF_CONFIG);
}

export function getResult(state: PublicGameState): GameResult | null {
  return state.result;
}

export function shootRange(character: Pick<Character, 'stationaryShots'>): number {
  return shootRangeOf(character, CTF_CONFIG);
}

export function legalActions(state: PublicGameState, id: string): Action[] {
  const actor = state.characters.find(c => c.id === id);
  return actor?.position && !state.result ? enumerate(state, actor, CTF_CONFIG) : [];
}

/** 適用於已解碼的 JSON。房間另驗場次、座位與截止時間，碰撞須等雙方結算。 */
export function isLegalAction(state: PublicGameState, id: string, action: unknown): action is Action {
  return legalActions(state, id).some(candidate => isDeepStrictEqual(candidate, action));
}

/** 每局每座只建立一次。選填的策略種子須獨立於地圖種子。 */
export function createBot(kind: Difficulty, id: string, strategySeed = 0): Bot {
  if (!isDifficulty(kind)) throw new Error('未知 GS AI');
  return productionBot(kind, id, CTF_CONFIG, strategySeed);
}
