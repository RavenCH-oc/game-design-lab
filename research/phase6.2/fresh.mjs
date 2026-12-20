import { randomInt } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createInitialState } from '../../dist/ctf-v1.0/index.mjs';

// 僅供定版後抽取新樣本。重跑既有保留組直接讀 seeds.json。
const load = path => JSON.parse(readFileSync(new URL(path,import.meta.url)));
const used = new Set([...load('d1/seeds.json'),...load('d2/seeds.json'),
  ...load('../phase6.0/official/run.json').seeds,750501]);
for (let seed=861701; seed<=865008; seed++) used.add(seed);
const layout = seed => createInitialState(seed).map.walls.map(p=>p.y*11+p.x).sort((a,b)=>a-b).join(',');
const walls = new Set(Array.from(used,layout));
const seeds = [];
let duplicates = 0;
while (seeds.length < 256) {
  const seed=randomInt(1000000,4294967296);
  const key=layout(seed);
  if (used.has(seed) || walls.has(key)) {duplicates++; continue;}
  walls.add(key);
  seeds.push(seed);
}
writeFileSync(process.argv[2],JSON.stringify(seeds,null,2)+'\n',{flag:'wx'});
console.log({excluded:used.size,duplicates,selected:seeds.length});
