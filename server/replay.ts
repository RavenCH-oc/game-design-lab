import type { Team } from '../games/ctf/core/index.ts';
import type { Action, CtfConfig, GameEvent, GameMap, PublicGameState, RulesId } from '../games/ctf/playtest/rules.ts';
import type { ScenarioId } from '../games/ctf/playtest/scenarioList.ts';
import type { MatchResult } from './protocol.ts';

export const STEAL_REPLAY_VERSION = 'ctf-v0.8-playtest-6';
export const DUAL_REPLAY_VERSION = 'ctf-v0.8-playtest-5';
export const LEGACY_REPLAY_VERSION = 'ctf-v0.8-playtest-1';
export const REPLAY_VERSION = 'ctf-v0.8-playtest-2';
export const MOBILITY_REPLAY_VERSION = 'ctf-v0.8-playtest-3';
export const CONTEST_REPLAY_VERSION = 'ctf-v0.8-playtest-4';

export interface ReplaySummary {
  throws: number;
  drops: number;
  maxThrowsPerFlag: number;
  breakable: number;
  destroyed: number;
  shots: number;
  hits: number;
  wallHits: number;
  knockdowns: number;
}

export interface ReplayRound {
  round: number;
  actions: Record<string, Action>;
  events: GameEvent[];
  state?: PublicGameState;
  throws?: Array<Extract<GameEvent, { type: 'flagThrown' }> & { distance: number }>;
}

export interface MatchReplay {
  version: typeof STEAL_REPLAY_VERSION | typeof DUAL_REPLAY_VERSION | typeof REPLAY_VERSION | typeof LEGACY_REPLAY_VERSION | typeof MOBILITY_REPLAY_VERSION | typeof CONTEST_REPLAY_VERSION;
  id: string;
  rules: RulesId;
  config: CtfConfig;
  seed: number;
  map: GameMap;
  players: Record<Team, { nickname: string; botId: string | null; botVersion?: string | null }>;
  scenario?: ScenarioId;
  initial?: PublicGameState;
  originalMap?: GameMap;
  roundCount?: number;
  summary?: ReplaySummary;
  rounds: ReplayRound[];
  status: 'playing' | 'finished' | 'abandoned';
  result: MatchResult | null;
  scores: Record<Team, number>;
  knockdowns: Record<Team, number>;
}

export function summarize(replay: MatchReplay): ReplaySummary {
  const summary: ReplaySummary = {
    throws: 0, drops: 0, maxThrowsPerFlag: 0, breakable: replay.map.breakable?.length ?? 0,
    destroyed: 0, shots: 0, hits: 0, wallHits: 0, knockdowns: 0,
  };
  let throwsOnCurrentFlag = 0;
  for (const { events } of replay.rounds) for (const event of events) {
    switch (event.type) {
      case 'flagAppeared': throwsOnCurrentFlag = 0; break;
      case 'flagThrown':
        summary.throws++;
        summary.maxThrowsPerFlag = Math.max(summary.maxThrowsPerFlag, ++throwsOnCurrentFlag);
        break;
      case 'flagDropped': if (event.reason === 'dropped') summary.drops++; break;
      case 'wallDestroyed': summary.destroyed++; break;
      case 'shot':
        summary.shots++;
        if (event.hitId) summary.hits++;
        if (event.wallHit) summary.wallHits++;
        break;
      case 'knockedDown': summary.knockdowns++; break;
    }
  }
  return summary;
}
