import * as original from '../core/index.ts';
import * as straight from './dist/straight/core/index.ts';
import * as eight from './dist/eight/core/index.ts';
import { createBot as originalBot } from '../bots/index.ts';
import { createBot as straightBot } from './dist/straight/bots/index.ts';
import { createBot as eightBot } from './dist/eight/bots/index.ts';
import * as phase3 from '../../../research/phase3/dist/core/index.ts';
import { createBot as phase3Bot } from '../../../research/phase3/dist/bots/index.ts';
import { selectWalls } from '../../../research/phase3/mechanics.ts';
import type { ActionMap, Bot, GameEvent, CtfConfig, GameMap, GameState } from '../../../research/phase3/dist/core/index.ts';
import { supportsWalls, type RulesId } from './rules.ts';

interface PlaytestEngine {
  createInitialState(config: CtfConfig, seed: number, fixedMap?: GameMap): GameState;
  resolveRound(state: GameState, actions: ActionMap, config: CtfConfig): { state: GameState; events: GameEvent[] };
  createBot(botId: string, seed: number, characterId: string, config: CtfConfig): Bot;
}

const engines: Record<RulesId, PlaytestEngine> = {
  A: {
    createInitialState: original.createInitialState,
    // 原核心會檢查傳入方向。這個型別轉換讓它能接收通訊格式中的任意方向並正常回報無效動作。
    resolveRound: (state, actions, config) => original.resolveRound(state, actions as original.ActionMap, config),
    createBot: originalBot,
  },
  CP: { ...straight, createBot: straightBot },
  EP: { ...eight, createBot: eightBot },
  W: researchEngine('W'),
  T: researchEngine('T'),
  TW: researchEngine('TW'),
};

function researchEngine(rules: RulesId): PlaytestEngine {
  return {
    createInitialState(config, seed, fixedMap) {
      const state = phase3.createInitialState(config, seed, fixedMap);
      if (supportsWalls(rules)) state.map.breakable = fixedMap?.breakable
        ? structuredClone(fixedMap.breakable) : selectWalls(state.map, seed);
      return state;
    },
    resolveRound: phase3.resolveRound,
    createBot: phase3Bot,
  };
}

export function engineFor(rules: RulesId): PlaytestEngine {
  return engines[rules];
}
