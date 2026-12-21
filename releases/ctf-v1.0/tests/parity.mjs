import assert from 'node:assert/strict';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { reference as old } from './reference.mjs';
import * as gs from '../../../games/ctf/official/index.ts';

const levels = ['easy', 'normal', 'hard', 'master'];
const seeds = [0, 1, 42, 4294967295, 861703, 861707, 861747, 890001, 891072, 892003, 892017, 892111,
  ...Array.from({ length: 52 }, (_, i) => 893001 + i)];
const jobs = seeds.flatMap((seed, i) => levels.flatMap(a => levels.map(b =>
  ({ seed, a, b, streams: i % 2 ? [67, 193] : [0, 0] }))));

function compare({ seed, a, b, streams }) {
  const label = [seed, a, b].join('/');
  const bots = api => [a, b].map((k, i) => api.createBot(k, i ? 'B1' : 'A1', streams[i]));
  const baseline = bots(old), current = bots(gs);
  let x = old.createInitialState(seed), y = gs.createInitialState(seed);
  assert.deepEqual(y, x, label);
  let decisions = 0;
  while (!x.result) {
    const round = label + '/' + (x.round + 1);
    const actions = {};
    assert.deepEqual(gs.toPublicState(y), old.toPublicState(x), round);
    for (const [i, c] of x.characters.entries()) {
      const before = old.getCharacterView(x, c.id), after = gs.getCharacterView(y, c.id);
      assert.deepEqual(after, before, round);
      assert(!('seed' in after.state || 'rngState' in after.state));
      assert.deepEqual(gs.legalActions(after.state, c.id), old.legalActions(before.state, c.id), round);
      assert.equal(gs.shootRange(y.characters[i]), old.shootRange(c), round);
      if (!c.position) continue;
      const action = current[i](after);
      assert.deepEqual(action, baseline[i](before), round + '/' + c.id);
      assert(gs.isLegalAction(after.state, c.id, action), round);
      actions[c.id] = action;
      decisions++;
    }
    const left = old.resolveRound(x, actions);
    const right = gs.resolveRound(y, actions);
    assert.deepEqual(right, left, round);
    x = left.state;
    y = right.state;
    assert(x.round <= 250, round);
  }
  assert.deepEqual(gs.getResult(y), x.result);
  assert.deepEqual(gs.toPublicState(y), old.toPublicState(x));
  return { rounds: x.round, decisions, winner: x.result.winner };
}

if (isMainThread) {
  const count = Math.min(6, availableParallelism());
  const results = await Promise.all(Array.from({ length: count }, (_, i) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: jobs.filter((_, j) => j % count === i) });
    worker.on('message', resolve);
    worker.on('error', reject);
    worker.on('exit', code => { if (code) reject(Error('worker ' + code)); });
  })));
  const all = results.flat();
  assert.equal(all.length, 1024);
  console.log(JSON.stringify({
    node: process.version, seeds: seeds.length, combinations: 16, matches: all.length,
    rounds: all.reduce((n, r) => n + r.rounds, 0),
    decisions: all.reduce((n, r) => n + r.decisions, 0),
    a: all.filter(r => r.winner === 'A').length, b: all.filter(r => r.winner === 'B').length,
    draws: all.filter(r => r.winner === null).length,
  }));
} else {
  parentPort.postMessage(workerData.map(compare));
}
