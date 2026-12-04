// 從待驗證的 repo 根目錄執行。只讀取引擎和固定局面，結果輸出至 stdout。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';

const fromRoot = file => import(pathToFileURL(resolve(file)));
const { engineFor } = await fromRoot('games/ctf/playtest/engine.ts');
const { roomConfig } = await fromRoot('games/ctf/playtest/rules.ts');
const { getCharacterView } = await fromRoot('games/ctf/core/index.ts');
const { SCENARIOS } = await fromRoot('games/ctf/playtest/scenarioList.ts');
const { scenarioOpening, scenarioOpponent } = await fromRoot('server/scenarios.ts');
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const matches = [];
for (const rules of ['A', 'CP', 'EP', 'T', 'W', 'TW']) {
  for (const [seed, a, b] of [[42, 'codex', 'codex'], [571002, 'attacker', 'codex'], [571012, 'codex', 'attacker']]) {
    const engine = engineFor(rules);
    const config = roomConfig(rules);
    let state = engine.createInitialState(config, seed);
    const opening = digest(state);
    const bots = [a, b].map((name, i) => engine.createBot(name, seed, state.characters[i].id, config));
    const trace = createHash('sha256');
    while (!state.result) {
      const actions = {};
      for (const [i, c] of state.characters.entries()) {
        if (c.position) actions[c.id] = bots[i](getCharacterView(state, c.id));
      }
      const next = engine.resolveRound(state, actions, config);
      trace.update(JSON.stringify([actions, next.events, next.state]));
      state = next.state;
    }
    matches.push({ rules, seed, a, b, opening, rounds: state.round, scores: state.scores,
      knockdowns: state.knockdowns, result: state.result, trace: trace.digest('hex') });
  }
}
const scenarios = [];
for (const [id, { rules, seed, a, b, round }] of Object.entries(SCENARIOS)) {
  const state = scenarioOpening(id);
  const lines = readFileSync(`research/phase3/replays/${rules}-${seed}-${a}-${b}.jsonl`, 'utf8').split('\n');
  const frame = JSON.parse(lines[round]);
  const actions = { ...frame.actions };
  if (state.characters.find(c => c.id === 'A1')?.position) {
    actions.A1 = scenarioOpponent(id)(getCharacterView(state, 'A1'));
  }
  const next = engineFor(rules).resolveRound(state, actions, roomConfig(rules));
  if (digest([actions, next.events, next.state]) !== digest([frame.actions, frame.events, frame.state])) {
    throw new Error(`局面與原回放不一致：${id}`);
  }
  scenarios.push({ id, round, opening: digest(state), frame: digest([actions, next.events, next.state]) });
}
if (process.argv.includes('--check')) {
  const expected = JSON.parse(readFileSync(new URL('../docs/migration/behavior.json', import.meta.url)));
  assert.deepEqual({ matches, scenarios }, expected);
  console.log(`符合來源基準：${matches.length} 場完整對局、${scenarios.length} 個固定局面`);
} else {
  console.log(JSON.stringify({ matches, scenarios }, null, 2));
}
