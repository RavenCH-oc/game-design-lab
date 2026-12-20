import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

export const read = path => gunzipSync(readFileSync(path)).toString().trim().split('\n').map(JSON.parse);
export const quantile = (sorted, q) => sorted[Math.ceil(q * sorted.length) - 1];
export const mean = values => values.reduce((a, b) => a + b, 0) / values.length;

export function groups(rows) {
  const results = new Map();
  for (const r of rows) {
    const a = r.stats.A.kind, b = r.stats.B.kind;
    const group = results.has(b + '/' + a) ? b + '/' + a : a + '/' + b;
    const t = group === a + '/' + b ? 'A' : 'B';
    const u = t === 'A' ? 'B' : 'A';
    if (!results.has(group)) results.set(group, []);
    results.get(group).push({ r, t, u, me: r.stats[t], foe: r.stats[u], diff: r.scores[t] - r.scores[u],
      win: Number(r.result.winner === t), draw: Number(!r.result.winner) });
  }
  return results;
}
if (import.meta.main) {
  const data = groups(process.argv.slice(2).flatMap(read));
  console.log('pair                 W-D-L    win%   diff   len  quiet30 / max   revisits   ground lost%  steals cvt%   p95 us');
  for (const [name, games] of data) {
    const sum = f => games.reduce((v, a) => v + f(a), 0);
    const w = sum(x => x.win), d = sum(x => x.draw), n = games.length;
    const us = games.flatMap(x => x.me.decisionUs).sort((a,b) => a-b);
    const rate = (a, b) => (100 * a / b).toFixed(1).padStart(5);
    console.log(name.padEnd(19), [w, d, n-w-d].join('-').padEnd(10), rate(w,n),
      mean(games.map(x => x.diff)).toFixed(2).padStart(6), Math.round(mean(games.map(x => x.r.rounds))),
      (sum(x => Number(x.r.maxQuiet >= 30)) + '/' + Math.max(...games.map(x => x.r.maxQuiet))).padStart(9),
      sum(x => x.me.revisits).toString().padStart(9), sum(x => x.me.ground).toString().padStart(8),
      rate(sum(x => x.me.ambushed), sum(x => x.me.ground)), sum(x => x.me.steals).toString().padStart(7),
      rate(sum(x => x.me.converted), sum(x => x.me.steals)), quantile(us, 0.95));
  }
}
