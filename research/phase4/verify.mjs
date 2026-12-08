import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { stripTypeScriptTypes } from 'node:module';
import { engineFor } from '../../games/ctf/playtest/engine.ts';
import { roomConfig } from '../../games/ctf/playtest/rules.ts';
import { verifyInputs } from '../verify-inputs.mjs';
import { setup } from './game.mjs';
import design from './design.json' with { type: 'json' };

verifyInputs(3);
const base = new URL('../../games/ctf/playtest/', import.meta.url);
const original = execFileSync('git', ['show', design.baseline + ':games/ctf/playtest/engine.ts'], { encoding: 'utf8' });
const source = original.replace(/from '([.][^']+)'/g, (_, path) => `from '${new URL(path, base).href}'`);
const { engineFor: baseline } = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(source)).toString('base64'));
const legacy = [];
for (const rules of ['A', 'CP', 'EP', 'T', 'W', 'TW']) {
  const config = roomConfig(rules);
  const old = baseline(rules), current = engineFor(rules);
  for (const seed of [42, 641001, 571012]) {
    let a = old.createInitialState(config, seed), b = current.createInitialState(config, seed);
    assert.deepEqual(a, b);
    const digest = createHash('sha256');
    const bots = ['A1', 'B1'].map((id, i) => old.createBot(i ? 'codex' : 'attacker', seed, id, config));
    while (!a.result) {
      const { seed: _seed, rngState: _rngState, ...view } = a;
      const actions = Object.fromEntries(a.characters.flatMap((c, i) => c.position
        ? [[c.id, bots[i]({ selfId: c.id, state: structuredClone(view) })]] : []));
      const before = old.resolveRound(a, actions, config);
      const after = current.resolveRound(b, actions, config);
      assert.deepEqual(after, before, `${rules}/${seed}/${a.round + 1}`);
      digest.update(JSON.stringify([actions, after.events, after.state]));
      a = before.state; b = after.state;
    }
    legacy.push({ rules, seed, rounds: a.round, result: a.result, sha256: digest.digest('hex') });
  }
}
const replays = [];
const replayDir = new URL('./replays/', import.meta.url);
for (const name of readdirSync(replayDir).sort()) {
  const [header, ...frames] = gunzipSync(readFileSync(new URL(name, replayDir))).toString().trimEnd().split('\n').map(JSON.parse);
  const { v, seed, initial } = header;
  const { engine, config, state } = setup(v, seed);
  assert.deepEqual(state, initial);
  let before = state;
  for (const frame of frames) {
    const after = engine.resolveRound(before, frame.actions, config);
    assert.deepEqual(after, { events: frame.events, state: frame.state }, name + '/' + frame.r);
    before = after.state;
  }
  assert(before.result);
  replays.push({ name, rounds: before.round });
}
writeFileSync(new URL('./raw/regression.json', import.meta.url), JSON.stringify({ legacy, replays }, null, 2) + '\n');
console.log(legacy.length, '場六案完整基準一致；', replays.length, '份第四輪回放通過');
