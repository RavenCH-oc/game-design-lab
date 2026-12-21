import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import * as gs from '../../dist/ctf-v1.0/index.mjs';
import { productionBot } from './dist/production.ts';

let replays = 0, decisions = 0;
for (const folder of ['../phase6.1/final/', '../phase6.2/final/', './replays/']) {
  const dir = new URL(folder,import.meta.url);
  for (const file of readdirSync(dir).filter(f=>f.endsWith('.json'))) {
    const record = JSON.parse(readFileSync(new URL(file,dir)));
    if (!Array.isArray(record.rounds)) continue;
    gs.verifyReplay(record);
    replays++;
    for (const kind of ['easy','hard']) for (const id of ['A1','B1']) {
      const before = productionBot(kind,id,gs.getConfig()), after = gs.createBot(kind,id);
      let state = record.initial;
      for (const round of record.rounds) {
        if (state.characters.find(c=>c.id===id).position) {
          const view = {selfId:id,state};
          assert.deepEqual(after(view),before(view),file + '/' + round.round + '/' + kind);
          decisions++;
        }
        state = round.state;
      }
    }
  }
}
console.log({replays,decisions});
