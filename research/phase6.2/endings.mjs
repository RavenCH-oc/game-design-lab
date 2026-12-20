import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import * as gs from '../../dist/ctf-v1.0/index.mjs';
import { play } from './match.mjs';
import { master } from '../../games/ctf/phase62/master.ts';

const [input, out, ...kinds] = process.argv.slice(2);
const load = file => JSON.parse(gunzipSync(readFileSync(file)));
const save = (file, data) => writeFileSync(file,gzipSync(JSON.stringify(data)));
if (!out) {
  // 依批次、原始列順序，取每個地圖首場能進入第 190 回合的完整對局。
  const batches = ['screen-c45','screen-c6'].map(f => load(new URL(f+'.json.gz',import.meta.url)));
  const chosen = new Map();
  for (const group of batches) for (const batch of Object.values(group)) for (const row of batch.rows) {
    if (row.rounds < 190 || chosen.has(row.seed)) continue;
    const { replay } = play(row.seed,row.stats.A.kind,row.stats.B.kind,true);
    assert.equal(replay.roundCount,row.rounds);
    chosen.set(row.seed,{ id: row.id, seed: row.seed, actions: replay.rounds.slice(0,189).map(f=>f.actions) });
  }
  save(input,Array.from(chosen.values()));
  console.log(chosen.size);
} else {
  const config = gs.getConfig();
  const cases = load(input);
  const team = ['A','B'];
  const rows = [];
  for (const c of cases) {
    let start = gs.createInitialState(c.seed);
    for (const actions of c.actions) start = gs.resolveRound(start,actions).state;
    assert.equal(start.round,189);
    for (const opponent of ['hybrid','hard']) for (const seat of [0,1]) for (const kind of kinds) {
      const bots = start.characters.map((p,i) => {
        const name = i === seat ? kind : opponent;
        return name === 'hard' ? gs.createBot(name,p.id) : master(name,p.id,config);
      });
      let s = start;
      while (!s.result) {
        const actions = {};
        for (const [i,x] of s.characters.entries()) if (x.position) actions[x.id] = bots[i](gs.getCharacterView(s,x.id));
        const next = gs.resolveRound(s,actions);
        assert(!next.events.some(e => e.type === 'invalidAction'));
        s = next.state;
      }
      const delta = score => score[team[seat]] - score[team[1-seat]];
      rows.push({ id:c.id, t:team[seat], score:delta(start.scores), kos:delta(start.knockdowns), flag:start.flag.status,
        kind, opponent, outcome: !s.result.winner ? 0 : s.result.winner === team[seat] ? 1 : -1, rounds:s.round, reason:s.result.reason });
    }
  }
  save(out,rows);
  for (const [group,batch] of Object.entries(Object.groupBy(rows,r=>r.kind+'/'+r.opponent))) {
    const cases = batch.filter(x=>!x.score);
    const tied = cases.filter(x=>!x.kos);
    const result = items => [1,0,-1].map(v=>items.filter(x=>x.outcome===v).length).join('/');
    console.log(group,'全',result(batch),'分平',result(cases),'雙平',result(tied),'落後',result(batch.filter(x=>x.score<0)));
  }
}
