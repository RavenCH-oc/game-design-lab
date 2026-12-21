import { isDeepStrictEqual as equal } from 'node:util';
import { CTF_CONFIG, type CtfConfig } from './core/config.ts';
import { initialState, toPublicState } from './core/state.ts';
import { settle } from './core/resolve.ts';
import type { ActionMap, GameEvent, GameMap, GameResult, PublicGameState, Team } from './core/types.ts';

export const replayVersion = 'ctf-v0.8-playtest-6';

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
  actions: ActionMap;
  events: GameEvent[];
  state: PublicGameState;
}

export interface MatchReplay {
  version: typeof replayVersion;
  id: string;
  rules: 'GS';
  config: CtfConfig;
  seed: number;
  map: GameMap;
  players: Record<Team, { nickname: string; botId: string | null; botVersion?: string | null }>;
  scenario?: 'steal-chase' | 'steal-risk' | 'steal-line';
  initial: PublicGameState;
  roundCount: number;
  summary?: ReplaySummary;
  rounds: ReplayRound[];
  status: 'playing' | 'finished' | 'abandoned';
  result: GameResult | { winner: Team; reason: 'opponentLeft' } | null;
  scores: Record<Team, number>;
  knockdowns: Record<Team, number>;
}

// v6 的舊摘要仍有投旗和拆牆等欄位，在 GS 一律為零。
function summarize(replay: MatchReplay): ReplaySummary {
  const summary = {
    throws: 0, drops: 0, maxThrowsPerFlag: 0, breakable: 0, destroyed: 0,
    shots: 0, hits: 0, wallHits: 0, knockdowns: 0,
  };
  for (const { events } of replay.rounds) for (const event of events) {
    if (event.type === 'flagDropped' && event.reason === 'dropped') summary.drops++;
    if (event.type === 'shot') {
      summary.shots++;
      if (event.hitId) summary.hits++;
    }
    if (event.type === 'knockedDown') summary.knockdowns++;
  }
  return summary;
}

function check(ok: boolean, key: string) {
  if (!ok) throw new Error('GS 回放不符 ' + key);
}

// 僅供歷史回放核對，不是開房選項。從種子重建，不能直接信任紀錄裡的初始狀態。
function opening({ scenario, seed }: MatchReplay) {
  const s = initialState(CTF_CONFIG, seed);
  if (scenario === undefined) return s;
  check(seed === 750501 && ['steal-chase', 'steal-risk', 'steal-line'].includes(scenario), '局面');
  s.round = 19;
  s.scores = { A: 1, B: 2 };
  const edge = scenario === 'steal-line';
  s.characters[0]!.position = { x: edge ? 8 : 4, y: 5 };
  s.characters[1]!.position = { x: edge ? 9 : scenario === 'steal-risk' ? 7 : 5, y: 5 };
  s.lastFlagSpawn = { x: 5, y: 5 };
  s.flag = scenario === 'steal-risk' ? { status: 'onGround', position: { x: 5, y: 5 } } :
    { status: 'carried', carrierId: 'B1' };
  return s;
}

/** 只重算實際輸入，不重新呼叫 AI。離開判負的事實由外層負責。 */
export function verifyReplay(r: MatchReplay): PublicGameState {
  check(r.rules === 'GS' && r.version === replayVersion && equal(r.config, CTF_CONFIG), '版本或設定');
  let state = opening(r);
  check(equal(r.map, state.map) && equal(r.initial, toPublicState(state)), '開局');
  for (const f of r.rounds) {
    check(!state.result && f.round === state.round + 1 && !!f.actions && typeof f.actions === 'object', '回合 ' + f.round);
    const out = settle(state, f.actions, CTF_CONFIG);
    state = out.state;
    check(equal(out.events, f.events) && equal(toPublicState(state), f.state), '事件或狀態 ' + f.round);
  }
  if (r.summary) check(equal(summarize(r), r.summary), '摘要');
  check(r.roundCount === state.round && equal(state.scores, r.scores) && equal(state.knockdowns, r.knockdowns), '結算');
  check(['playing', 'abandoned', 'finished'].includes(r.status) && (r.status === 'finished') === Boolean(r.result) &&
    (r.result?.reason === 'opponentLeft' ? !state.result && ['A', 'B'].includes(r.result.winner) :
      equal(r.result, state.result)), '勝負');
  return toPublicState(state);
}
