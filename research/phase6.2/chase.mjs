import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { read } from './summary.mjs';
import { play } from './match.mjs';

// D1 已列開發。對相同的 Hard、lure 座次重放定版策略，單列長追逐的變化。
const games = read(new URL('d1/matches.jsonl.gz',import.meta.url));
const rows = [];
for (const kind of ['hard','lure']) {
  const before = games.filter(g => g.stats.A.kind === kind || g.stats.B.kind === kind);
  const after = before.map(g => play(g.seed,g.stats.A.kind,g.stats.B.kind));
  for (const group of [before,after]) {
    console.log(kind,group.length,{
      won:group.filter(g=>g.result.winner && g.stats[g.result.winner].kind === 'master').length,
      drawn:group.filter(g=>!g.result.winner).length,
      quiet:group.filter(g=>g.maxQuiet>=30).length,
      peak:Math.max(...group.map(g=>g.maxQuiet)),
      severe:group.filter(g=>g.maxQuiet>=70).length,
    });
  }
  console.log('兩版皆有長冷場',before.filter((g,i)=>g.maxQuiet>=30 && after[i].maxQuiet>=30).length);
  rows.push(...after);
}
writeFileSync(process.argv[2],gzipSync(rows.map(g=>JSON.stringify(g,(k,v)=>k==='decisionUs'?undefined:v)).join('\n')+'\n'));
