import { isDifficulty } from '../official/metadata.ts';
import { productionBot } from '../official/bots/index.ts';
import { initialState } from '../official/core/state.ts';
import { settle } from '../official/core/resolve.ts';
import type { ActionMap as GsActions } from '../official/core/types.ts';
import * as original from '../core/index.ts';
import * as straight from './dist/straight/core/index.ts';
import * as eight from './dist/eight/core/index.ts';
import { createBot as originalBot } from '../bots/index.ts';
import { createBot as straightBot } from './dist/straight/bots/index.ts';
import { createBot as eightBot } from './dist/eight/bots/index.ts';
import * as phase3 from '../../../research/phase3/dist/core/index.ts';
import { createBot as phase3Bot } from '../../../research/phase3/dist/bots/index.ts';
import { selectWalls } from '../../../research/phase3/mechanics.ts';
import type { ActionMap as Phase3Actions } from '../../../research/phase3/dist/core/index.ts';
import * as phase4 from '../phase4/engine.ts';
import { createPhase4Bot } from '../phase4/bots.ts';
import { generatePillarMap } from '../phase4/pillars.ts';
import { initialContestState, resolveContestRound, type CollisionRules, type ActionMap as ContestActions } from '../phase41/engine.ts';
import { createContestBot } from '../phase41/dist/bots.ts';
import { supportsWalls, type Action, type Bot, type CtfConfig, type GameEvent, type GameMap, type GameState, type RulesId } from './rules.ts';

import { initialDual, resolveDual } from '../phase5/engine.ts';
import { strategic } from '../phase5/bot.ts';

import { policy } from '../phase51/variants.ts';

const dual: PlaytestEngine = {
  createInitialState: initialDual,
  resolveRound: (state, actions, config) => resolveDual(state, actions as ContestActions, config),
  createBot: (id, _, self, config) => strategic(id, self, config),
};

interface PlaytestEngine {
  createInitialState(config: CtfConfig, seed: number, fixedMap?: GameMap): GameState;
  resolveRound(state: GameState, actions: Record<string, Action | undefined>, config: CtfConfig): { state: GameState; events: GameEvent[] };
  createBot(botId: string, seed: number, characterId: string, config: CtfConfig): Bot;
}

const engines: Record<RulesId, PlaytestEngine> = {
  GS: {
    createInitialState: (_, seed, map) => initialState(undefined, seed, map),
    resolveRound: (s, actions, config) => settle(s, actions as GsActions, config),
    createBot: (kind, _, id, c) => isDifficulty(kind) ? productionBot(kind, id, c) : policy(kind, id, c),
  },
  GF: dual, GMF: dual,
  A: {
    createInitialState: original.createInitialState,
    // 原核心會檢查傳入方向。這個型別轉換讓它能接收通訊格式中的任意方向並正常回報無效動作。
    resolveRound: (state, actions, config) => original.resolveRound(state, actions as original.ActionMap, config),
    createBot: originalBot,
  },
  CP: { ...straight, resolveRound: (state, actions, config) => straight.resolveRound(state, actions as straight.ActionMap, config), createBot: straightBot },
  EP: { ...eight, resolveRound: (state, actions, config) => eight.resolveRound(state, actions as eight.ActionMap, config), createBot: eightBot },
  W: researchEngine('W'),
  T: researchEngine('T'),
  TW: researchEngine('TW'),
  G: mobilityEngine('G'),
  M: mobilityEngine('M'),
  GM: mobilityEngine('GM'),
  MC1: contestEngine('MC1'),
  MC2: contestEngine('MC2'),
  MC3: contestEngine('MC3'),
};

function contestEngine(rules: CollisionRules): PlaytestEngine {
  return {
    createInitialState: initialContestState,
    resolveRound: (state, actions, config) => resolveContestRound(state, actions as ContestActions, config),
    createBot(id, seed, characterId, config) {
      return id === 'codex' || id === 'attacker' ? createContestBot(rules, id, seed, characterId, { config }) :
        eightBot(id, seed, characterId, config);
    },
  };
}

function researchEngine(rules: RulesId): PlaytestEngine {
  return {
    createInitialState(config, seed, fixedMap) {
      const state = phase3.createInitialState(config, seed, fixedMap);
      if (supportsWalls(rules)) state.map.breakable = fixedMap?.breakable
        ? structuredClone(fixedMap.breakable) : selectWalls(state.map, seed);
      return state;
    },
    resolveRound: (state, actions, config) => phase3.resolveRound(state, actions as Phase3Actions, config),
    createBot: phase3Bot,
  };
}

function mobilityEngine(rules: phase4.Phase4Rules): PlaytestEngine {
  return {
    createInitialState: (config, seed, fixedMap) =>
      phase4.createInitialState(config, seed, fixedMap ?? (rules === 'M' ? undefined : generatePillarMap(seed).map)),
    resolveRound: (state, actions, config) => phase4.resolveRound(state, actions as phase4.ActionMap, config),
    createBot(botId, seed, characterId, config) {
      if (rules !== 'G' && (botId === 'codex' || botId === 'attacker')) return createPhase4Bot(rules, botId, seed, characterId, { config });
      return eightBot(botId, seed, characterId, config);
    },
  };
}

export function engineFor(rules: RulesId): PlaytestEngine {
  return engines[rules];
}
