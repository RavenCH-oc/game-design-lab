import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspect, isDeepStrictEqual } from 'node:util';
import { engineFor } from '../games/ctf/playtest/engine.ts';
import { isRulesId } from '../games/ctf/playtest/rules.ts';
import { isValidSeed } from '../games/ctf/core/index.ts';
import { PLAYTEST_SCENARIOS, isScenarioId } from '../games/ctf/playtest/scenarioList.ts';
import { scenarioOpening } from './scenarios.ts';
import { renderBoard as singleBoard } from '../games/ctf/scripts/renderBoard.ts';
import { toPublicState } from '../games/ctf/phase5/engine.ts';
import { STEAL_REPLAY_VERSION, DUAL_REPLAY_VERSION, CONTEST_REPLAY_VERSION, LEGACY_REPLAY_VERSION, MOBILITY_REPLAY_VERSION, REPLAY_VERSION, summarize, type MatchReplay } from './replay.ts';

function renderBoard(state:import('../games/ctf/playtest/rules.ts').GameState){
  return singleBoard(state)+(state.second?'\nα '+JSON.stringify(state.flag)+'  β '+JSON.stringify(state.second.flag):'');
}
const [file, requestedRound] = process.argv.slice(2);
try {
  if (!file) throw new Error('用法：npm run playtest:replay -- <紀錄.json> [回合]');
  const replay: MatchReplay = JSON.parse(readFileSync(file, 'utf8'));
  assert((replay.version === DUAL_REPLAY_VERSION) === (replay.rules === 'GF' || replay.rules === 'GMF'));
  assert((replay.version===STEAL_REPLAY_VERSION)===(replay.rules==='GS'));
  assert([STEAL_REPLAY_VERSION, DUAL_REPLAY_VERSION, LEGACY_REPLAY_VERSION, REPLAY_VERSION, MOBILITY_REPLAY_VERSION, CONTEST_REPLAY_VERSION].includes(replay.version) && isRulesId(replay.rules)
    && isValidSeed(replay.seed), '紀錄版本、規則或種子無效');
  if (replay.scenario !== undefined) {
    assert(isScenarioId(replay.scenario), '固定局面無效');
    assert(PLAYTEST_SCENARIOS[replay.scenario].rules === replay.rules && PLAYTEST_SCENARIOS[replay.scenario].seed === replay.seed, '固定局面與紀錄不符');
  }
  const engine = engineFor(replay.rules);
  let state = replay.scenario ? scenarioOpening(replay.scenario) : engine.createInitialState(replay.config, replay.seed, replay.map);
  if (replay.version === STEAL_REPLAY_VERSION || replay.version === DUAL_REPLAY_VERSION) {
    assert(replay.initial && replay.rounds.every(frame=>frame.state),'回放缺少逐回狀態');
    assert.deepEqual(state.map,replay.map);
  }
  if (replay.initial) assert.deepEqual(toPublicState(state), replay.initial);
  const selected = requestedRound === undefined ? null : Number(requestedRound);
  if (selected !== null) assert(Number.isInteger(selected) && selected >= state.round &&
    selected <= state.round + replay.rounds.length, '指定回合不在紀錄範圍內');
  let boardAtRound = selected === state.round ? renderBoard(state) : null;
  for (const frame of replay.rounds) {
    const output = engine.resolveRound(state, frame.actions, replay.config);
    assert(output.state.round === state.round + 1 && output.state.round === frame.round &&
      isDeepStrictEqual(output.events, frame.events), `第 ${frame.round} 回合無法重現`);
    state = output.state;
    if (frame.state) assert.deepEqual(toPublicState(state), frame.state, `第 ${frame.round} 回合場面不同`);
    if (selected === frame.round) {
      boardAtRound = renderBoard(state) + '\n' + inspect({ actions: frame.actions, events: output.events }, { depth: null, colors: false });
    }
  }
  if (replay.summary) assert.deepEqual(summarize(replay), replay.summary);
  if (replay.roundCount !== undefined) assert.equal(state.round, replay.roundCount);
  assert.deepEqual(state.scores, replay.scores);
  assert.deepEqual(state.knockdowns, replay.knockdowns);
  const coreResult = replay.result?.reason === 'opponentLeft' ? null : replay.result;
  assert.deepEqual(state.result, coreResult);
  console.log(`規則 ${replay.rules} · 種子 ${replay.seed} · 已核對 ${state.round} 回合`);
  console.log(boardAtRound ?? renderBoard(state));
  console.log(inspect({ scores: state.scores, knockdowns: state.knockdowns, status: replay.status, result: replay.result }));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
