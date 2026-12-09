import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createPhase4Bot } from '../../games/ctf/phase4/bots.ts';
import { createContestBot } from '../../games/ctf/phase41/dist/bots.ts';
import { contestFixture, fixedCases } from '../../games/ctf/phase41/tactics.ts';
import { contestConfig, getCharacterView, initialContestState, resolveContestRound } from '../../games/ctf/phase41/engine.ts';
import { move, shoot, stay } from '../../games/ctf/phase4/tactics.ts';

const read = url => gunzipSync(readFileSync(url)).toString().trimEnd().split('\n').map(JSON.parse);
const raw = new URL('./raw/', import.meta.url);
const compact = (result) => ({ events: result.events, positions: result.state.characters.map(c => c.position),
  flag: result.state.flag, priority: result.state.collisionPriority, scores: result.state.scores });
const saved = fixedCases.map(({ rules, id, A1, B1 }) => {
  const before = contestFixture(rules, id === 'leading-score' ? 'leading' : id);
  const config = contestConfig(rules);
  const initial = id === 'leading-score' ?
    resolveContestRound(before, { A1: move('down'), B1: move('up') }, config).state : before;
  return { id, rules, initial, actions: { A1, B1 }, ...compact(resolveContestRound(initial, { A1, B1 }, config)) };
});

const long = read(new URL('../phase4/replays/M-651001-codex-codex.jsonl.gz', import.meta.url));
const round = 174, opening = long[round - 1].state, recorded = long[round].actions;
const replayed = [];
for (const v of ['M', 'MC1', 'MC2', 'MC3']) for (const side of v === 'MC2' || v === 'MC3' ? ['A', 'B'] : [null]) {
  const traces = [];
  const bots = ['A1', 'B1'].map(id => createContestBot(v, 'codex', 651001, id,
    { inspect(trace) { if (traces.record) traces.push({ id, ...trace }); } }));
  // 原 M 重建完整決策記憶，新規則只暖身最近六回合，避免把假想優先權套到整場歷史。
  const history = v === 'M' ? long.slice(0, round - 1) : long.slice(round - 7, round - 1);
  const withPriority = state => side ? { ...state, collisionPriority: side } : state;
  for (const frame of history) {
    const node = withPriority(frame.initial ?? frame.state);
    for (const [i, c] of node.characters.entries()) if (c.position) bots[i](getCharacterView(node, c.id));
  }
  traces.record = true;
  const before = withPriority(opening);
  const config = contestConfig(v);
  const suggested = Object.fromEntries(before.characters.map((c, i) => [c.id, bots[i](getCharacterView(before, c.id))]));
  if (v === 'M') {
    for (const c of before.characters) {
      const original = createPhase4Bot('M', 'codex', 651001, c.id);
      for (const frame of history) {
        const node = frame.initial ?? frame.state;
        if (node.characters.find(ch => ch.id === c.id).position) original(getCharacterView(node, c.id));
      }
      assert.deepEqual(suggested[c.id], original(getCharacterView(before, c.id)));
    }
  }
  const comparisons = Object.entries({
    original: recorded, bluePreAim: { A1: shoot('right'), B1: recorded.B1 },
    redPreAim: { A1: recorded.A1, B1: shoot('down') },
    blueSideStep: { A1: move('up'), B1: recorded.B1 }, stationary: { A1: stay, B1: recorded.B1 },
    suggested,
  }).map(([scenario, actions]) => {
    const first = resolveContestRound(before, actions, config);
    return { scenario, actions, first: compact(first),
      thenRepeatContest: compact(resolveContestRound(first.state, recorded, config)) };
  });
  replayed.push({ v, side, round, before, traces, suggested, comparisons });
}
writeFileSync(new URL('tactics.json', raw), JSON.stringify({ saved, replayed }, null, 2) + '\n');

const paths = [
  ...readdirSync(new URL('./replays/', import.meta.url)).map(name => ({ name, url: new URL('./replays/' + name, import.meta.url) })),
  ...['EP', 'G', 'M', 'GM', 'W'].map(v => {
    const name = `${v}-651001-codex-codex.jsonl.gz`;
    return { name, url: new URL('../phase4/replays/' + name, import.meta.url) };
  }),
];
const verified = [];
for (const { name, url } of paths) {
  const [header, ...frames] = read(url);
  const fresh = header.config ? initialContestState(header.config, header.seed) : null;
  if (fresh) assert.deepEqual(fresh, header.initial);
  // 舊資料直接用既有預設與原動作逐回合結算，不重新呼叫 AI。
  const old = fresh ? null : await import('../../games/ctf/playtest/engine.ts');
  const config = header.config ?? (await import('../../games/ctf/playtest/rules.ts')).roomConfig(header.v);
  let state = header.initial;
  for (const f of frames) {
    const step = old ? old.engineFor(header.v).resolveRound(state, f.actions, config) : resolveContestRound(state, f.actions, config);
    assert.deepEqual(step, { state: f.state, events: f.events }, name + '/' + f.state.round);
    state = step.state;
  }
  assert(state.result);
  verified.push({ name, rounds: state.round });
}
writeFileSync(new URL('replay-checks.json', raw), JSON.stringify(verified, null, 2) + '\n');
console.log(saved.length, '固定分支；', replayed.length, '歷史局面比較；', verified.length, '逐回放核對');
