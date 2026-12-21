import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createInitialState } from '../../dist/ctf-v1.0/index.mjs';
import { play } from './match.mjs';

const output = process.argv[2];
assert(output && !existsSync(output), '請指定新目錄');
const seeds = JSON.parse(readFileSync(new URL('seeds.json',import.meta.url)));
const used = new Set(['d1','d2'].flatMap(dir=>JSON.parse(readFileSync(new URL(dir+'/seeds.json',import.meta.url)))));
assert(seeds.every(seed=>seed>=1000000 && !used.has(seed)));
assert.equal(new Set(seeds).size,256);
const maps = new Set(seeds.map(seed => JSON.stringify(createInitialState(seed).map.walls.map(p=>p.y*11+p.x).sort((a,b)=>a-b))));
const counts = { hard:256, normal:256, easy:96, master:128, codex:96, counter:96, attacker:96,
  runner:96, trade:96, lure:96, switch:96, duel:96, secure:96, tempo:128, hybrid:128,
  expert:128, listen:128, broad:128, critical:128 };
mkdirSync(output,{ recursive:true });
const rows = [];
const start = performance.now();
for (const [kind, n] of Object.entries(counts)) {
  for (const seed of seeds.slice(0,n)) {
    rows.push(play(seed,'master',kind));
    if (kind !== 'master') rows.push(play(seed,kind,'master'));
  }
  console.log(kind,rows.length,Math.round((performance.now()-start)/1000)+'s');
}
writeFileSync(join(output,'matches.jsonl.gz'),gzipSync(rows.map(r=>JSON.stringify(r)).join('\n')+'\n',{level:9}));
writeFileSync(join(output,'run.json'),JSON.stringify({
  rules:'GS', strategy:'14558c648c0ed180b99ca27f511a643ea093d5f7', botVersion:'phase62-1', strategySeed:0,
  reference:'824aec86b5b8c5336b0ff2da232748b422de2d09', later:'a8b063ba02d526d365c88d4e647b6aed4f97c2c6',
  node:process.version, platform:process.platform,
  cpu:cpus()[0].model.trim(), workers:1, counts, wallLayouts:maps.size, games:rows.length, elapsedMs:Math.round(performance.now()-start),
},null,2)+'\n');
