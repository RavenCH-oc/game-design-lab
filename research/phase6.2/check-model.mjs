import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as gs from '../../dist/ctf-v1.0/index.mjs';
import { arena, actionOf } from '../../games/ctf/phase62/arena.ts';

// 全矩陣與獨立發布核心逐格比對。新抽出的隱藏點不屬於回合開始可知的資訊。
let count = 0;
for (const file of ['loss', 'retake', 'stall']) {
  const replay = JSON.parse(readFileSync(new URL('../phase6.1/final/' + file + '.json', import.meta.url)));
  let s = gs.createInitialState(replay.seed);
  const model = arena(s.map, gs.getConfig(), 'A');
  for (const frame of replay.rounds) {
    const n = model.read(gs.toPublicState(s));
    for (const a of model.choices(n, true)) for (const b of model.choices(n, false)) {
      const actions = { A1: actionOf(a), B1: actionOf(b) };
      const { state, events } = gs.resolveRound(s, actions);
      assert(!events.some(e => e.type === 'invalidAction'));
      const expected = model.read(gs.toPublicState(state));
      if (events.some(e => e.type === 'flagAnnounced')) {
        expected.flag = -1;
        expected.delay = 0;
      }
      assert.deepEqual(model.resolve(n, a, b), expected, JSON.stringify([replay.seed, s.round, actions]));
      count++;
    }
    s = gs.resolveRound(s, frame.actions).state;
  }
}
console.log('同步推演與 GS 結算一致', count);
