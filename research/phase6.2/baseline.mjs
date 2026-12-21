import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { play } from './match.mjs';

const read = name => readFileSync(new URL('../phase6.1/final/' + name, import.meta.url), 'utf8');
for (const name of ['loss', 'retake', 'stall']) {
  const r = JSON.parse(read(name + '.json'));
  assert.deepEqual(play(r.seed, r.players.A.botId, r.players.B.botId, true).replay, r);
  console.log('逐回合一致', r.id);
}
const n = { games: 0, flags: 0, multi: 0, long: 0, quiet: 0, hard: 0, ground: 0, ambushed: 0,
  carriedLoops: 0, converted: 0, retaken: 0, steals: 0 };
for (const old of read('matches.jsonl').trim().split('\n').map(JSON.parse)) {
  const { A, B } = old.stats;
  if (A.kind !== 'hard' && B.kind !== 'hard') continue;
  const row = play(old.seed, A.kind, B.kind);
  n.games++;
  n.long += Number(row.maxScoreless >= 30);
  n.quiet += Number(row.maxQuiet >= 30);
  n.multi += row.multi;
  n.flags += row.stats.A.ground + row.stats.B.ground;
  for (const key of ['scores', 'knockdowns', 'rounds', 'result', 'maxScoreless', 'maxQuiet', 'maxInert']) {
    assert.deepEqual(row[key], old[key], row.id + ' ' + key);
  }
  for (const t of ['A', 'B']) {
    const s = row.stats[t];
    for (const key of ['pickups', 'steals', 'converted', 'retaken', 'blocked', 'shots', 'moveShots', 'drops']) {
      assert.equal(s[key], old.stats[t][key], row.id + ' ' + key);
    }
    if (s.kind !== 'hard') continue;
    n.hard++;
    n.carriedLoops += Number(s.revisits >= 3);
    for (const key of ['ground', 'ambushed', 'converted', 'retaken', 'steals']) n[key] += s[key];
  }
}
console.log(JSON.stringify(n));
