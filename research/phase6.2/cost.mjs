import { cpus } from 'node:os';
import * as gs from '../../dist/ctf-v1.0/index.mjs';
import { scenarioOpening } from '../../server/scenarios.ts';
import { quantile, mean } from './summary.mjs';
import { arena } from '../../games/ctf/phase62/arena.ts';

const config = gs.getConfig();
const opening = scenarioOpening('steal-risk');
const g = arena(opening.map, config, 'A');
// 在原地圖上遍歷兩個在場角色的公開位置，找出雙方候選乘積最大的可見交戰局面。
// 只用來測壓，不列入勝率或當作真人對戰。
const free = g.cells.filter(p => !opening.map.walls.some(w => p.x === w.x && p.y === w.y));
let stress, size = 0;
for (const a of free) for (const b of free) {
  if (a === b || g.key(a) === g.them.spawn || g.key(b) === g.us.spawn) continue;
  if (Math.abs(a.x-b.x)+Math.abs(a.y-b.y)>4) continue;
  opening.characters[0].position = a;
  opening.characters[1].position = b;
  const n = g.read(opening);
  const pairs = g.choices(n,true).length * g.choices(n,false).length;
  if (pairs > size) {
    size = pairs;
    stress = gs.getCharacterView(opening,'A1');
  }
}
const start = gs.getCharacterView(gs.createInitialState(opening.seed),'A1');
const tight = gs.getCharacterView(scenarioOpening('steal-chase'),'A1');
function sample(rooms, scene, cold) {
  const list = [];
  for (let k = 0; k < (rooms === 1 ? 200 : 45); k++) {
    const bots = Array.from({length: rooms}, (_, i) => gs.createBot('master','A1',k*rooms + i));
    if (!cold) for (const bot of bots) bot(start);
    const t = performance.now();
    for (const bot of bots) bot(scene);
    list.push(Math.round((performance.now() - t) * 1000));
  }
  list.sort((a,b)=>a-b);
  return { rooms, batches:list.length, mean:Math.round(mean(list)),
    p50:quantile(list,.5),p95:quantile(list,.95),p99:quantile(list,.99),max:list.at(-1) };
}
const results = {
  node:process.version, cpu:cpus()[0].model, unit:'us', size, positions:stress.state.characters.map(c=>c.position),
  startup:sample(1,start,true), steal:sample(1,tight,false),
  stress:[1,8,16,32].map(n=>sample(n,stress,false)),
};
console.log(JSON.stringify(results,null,2));
