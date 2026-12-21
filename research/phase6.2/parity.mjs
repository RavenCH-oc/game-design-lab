import assert from 'node:assert/strict';
import * as gs from '../../dist/ctf-v1.0/index.mjs';
import { master } from './dist/master.ts';
import { trial } from './dist/trials.ts';
import { masterBot } from './dist/corner.ts';
import { createGeometry } from '../../games/ctf/playtest/dist/eight/bots/codex/geometry.ts';
import { legalActions } from '../../games/ctf/phase4/bots.ts';

const config = gs.getConfig();
let games = 0, decisions = 0;
for (let seed = 862701; seed < 862717; seed++) for (const kind of ['hard','tempo','listen']) for (const seat of [0,1]) {
  let s = gs.createInitialState(seed);
  const id = s.characters[seat].id;
  const opponent = s.characters[1-seat].id;
  const reference = masterBot(id,config,0,'late');
  const candidate = gs.createBot('master',id);
  const rival = kind === 'hard' ? gs.createBot(kind,opponent) :
    kind === 'listen' ? trial(kind,opponent,config) : master(kind,opponent,config);
  const geo = createGeometry(s.map, config.shootRange);
  while (!s.result) {
    const actions = {};
    const c = s.characters[seat];
    if (c.position) {
      const view = gs.getCharacterView(s,id);
      const pick = candidate(view);
      const changed = gs.getCharacterView({...s,seed:9,rngState:17,secondRng:35},id);
      const message = [seed,kind,seat,s.round].join('/');
      assert.deepEqual(view,changed,message);
      assert.deepEqual(pick,reference(changed),message);
      assert(legalActions(view.state,c,config,geo).some(a => JSON.stringify(a) === JSON.stringify(pick)),message);
      actions[id] = pick;
      decisions++;
    }
    if (s.characters[1-seat].position) actions[opponent] = rival(gs.getCharacterView(s,opponent));
    s = gs.resolveRound(s,actions).state;
  }
  games++;
}
console.log({ games, decisions });
