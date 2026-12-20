import { createWriteStream } from 'node:fs';
import * as gs from '../../dist/ctf-v1.0/index.mjs';
import { arena, actionOf } from '../../games/ctf/phase62/arena.ts';
import { actionFeatures } from '../../games/ctf/phase62/features.ts';
import { positionFeatures } from '../../games/ctf/phase62/position.ts';
import { plans } from '../../games/ctf/phase62/tactics.ts';
import { read } from './summary.mjs';

const [source, output, mode] = process.argv.slice(2);
const config = gs.getConfig();
let samples = 0, skipped = 0;
const file = createWriteStream(output);
for (const { seed, actions } of read(source)) {
  let s = gs.createInitialState(seed);
  const g = arena(s.map, config, 'A');
  const a = plans(g,g.us,g.them), b = plans(g,g.them,g.us);
  let pending = [];
  const seen = new Map();
  const rows = [];
  for (const played of actions) {
    const n = g.read(gs.toPublicState(s));
    s = gs.resolveRound(s, played).state;
    if (mode === 'value') {
      if (n.flag >= 0 || n.owner) pending.push(n);
      if (s.scores.A !== n.score || s.scores.B !== n.against) {
        for (const point of pending) {
          const x = positionFeatures(g, point, true, a), y = positionFeatures(g, point, false, b);
          rows.push(seed, 2, Number(s.scores.B !== n.against), x.length, ...x, ...y);
          samples++;
        }
        pending = [];
      }
      if (s.flag.status === 'hidden') pending = [];
      continue;
    }
    if (n.me.down || n.foe.down || g.us.path[n.me.pos].dist[n.foe.pos] > 4) continue;
    const key = [n.me.pos,n.foe.pos,n.me.hp,n.foe.hp,n.owner,n.flag].join('/');
    const repeats = seen.get(key) ?? 0;
    if (repeats >= 3) continue;
    seen.set(key, repeats + 1);
    for (const own of [true, false]) {
      const options = g.choices(n, own);
      if (options.length < 2) continue;
      const label = JSON.stringify(played[own ? 'A1' : 'B1']);
      const target = options.findIndex(o => JSON.stringify(actionOf(o)) === label);
      if (target < 0) { skipped++; continue; }
      const features = actionFeatures(g, n, own, options);
      rows.push(seed, options.length, target, features[0].length);
      for (const v of features) rows.push(...v);
      samples++;
    }
  }
  file.write(Buffer.from(Float32Array.from(rows).buffer));
}
file.end();
console.log({ samples, skipped });
