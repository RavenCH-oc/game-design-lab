import { readFileSync } from 'node:fs';
import { getCharacterView } from '../games/ctf/core/index.ts';
import { engineFor } from '../games/ctf/playtest/engine.ts';
import { roomConfig, type GameState } from '../games/ctf/playtest/rules.ts';
import { fixture } from '../games/ctf/phase5/tactics.ts';
import { isDualScenario, isContestScenario, isPhase4Scenario, PLAYTEST_SCENARIOS, type ScenarioId } from '../games/ctf/playtest/scenarioList.ts';
import { tactics } from '../games/ctf/phase4/tactics.ts';
import { contestFixture } from '../games/ctf/phase41/tactics.ts';

const cache = new Map<ScenarioId, GameState[]>();
export function scenarioHistory(id: ScenarioId): readonly GameState[] {
  if(isDualScenario(id)) return [fixture(id)];
  const cached = cache.get(id);
  if (cached) return cached;
  if (isContestScenario(id)) {
    const { rules, fixture } = PLAYTEST_SCENARIOS[id];
    const states = [contestFixture(rules, fixture)];
    cache.set(id, states);
    return states;
  }
  if (isPhase4Scenario(id)) {
    const fixture = tactics().find(entry => entry.id === PLAYTEST_SCENARIOS[id].fixture);
    if (!fixture) throw new Error(`找不到固定局面 ${id}`);
    const states = [fixture.state];
    cache.set(id, states);
    return states;
  }
  const { rules, seed, a, b, round } = PLAYTEST_SCENARIOS[id];
  const file = new URL(`../research/phase3/replays/${rules}-${seed}-${a}-${b}.jsonl`, import.meta.url);
  const [header, ...frames] = readFileSync(file, 'utf8').trimEnd().split('\n').slice(0, round).map(line => JSON.parse(line));
  const states: GameState[] = [header.initial, ...frames.map(frame => frame.state)];
  if (states.length !== round || states.some((s, i) => s.round !== i || s.seed !== seed || s.result)) {
    throw new Error(`固定局面 ${id} 的重播資料不完整`);
  }
  cache.set(id, states);
  return states;
}

export function scenarioOpening(id: ScenarioId): GameState {
  return structuredClone(scenarioHistory(id).at(-1)!);
}

export function scenarioOpponent(id: ScenarioId) {
  if (isDualScenario(id) || isPhase4Scenario(id) || isContestScenario(id)) {
    const { rules, seed } = PLAYTEST_SCENARIOS[id];
    return engineFor(rules).createBot('codex', seed, 'B1', roomConfig(rules));
  }
  const { rules, seed, a } = PLAYTEST_SCENARIOS[id];
  const bot = engineFor(rules).createBot(a, seed, 'A1', roomConfig(rules));
  for (const state of scenarioHistory(id).slice(0, -1)) {
    if (state.characters.some(c => c.id === 'A1' && c.position)) bot(getCharacterView(state, 'A1'));
  }
  return bot;
}
