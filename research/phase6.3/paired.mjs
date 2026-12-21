import { rowsOf } from './run.mjs';

const rows = rowsOf(process.argv[2] ?? 'final.gz');
const versus = (a,b) => rows.filter(r => r.stats.A.kind === a && r.stats.B.kind === b ||
  r.stats.A.kind === b && r.stats.B.kind === a);
const mean = x => x.reduce((a,b)=>a+b,0)/x.length;

// 依種子聚合換邊的兩局，再以地圖為抽樣單位算近似 95% 區間。
function estimate(values) {
  const pairs = new Map();
  for (const [seed,x] of values) pairs.set(seed,(pairs.get(seed) ?? 0)+x/2);
  const sample = [...pairs.values()];
  const m = mean(sample);
  const margin = 1.96*Math.sqrt(mean(sample.map(x=>(x-m)**2))/(sample.length-1));
  return [m,m-margin,m+margin].map(x=>(x*100).toFixed(1));
}
for (const [a,b] of [['normal','easy'],['hard','normal'],['normal','old'],['master','hard'],
  ['master','original'],['master','expert'],['original','expert'],['cover','normal'],['armed','normal']]) {
  const vs = versus(a,b);
  const chase = vs.map(r=>Math.max(r.stats.A.maxChase,r.stats.B.maxChase));
  console.log(a,b,estimate(vs.map(r=>[r.seed,Number(r.stats[r.result.winner]?.kind===a)])),
    '追逐≥30／最長',chase.filter(x=>x>=30).length,Math.max(...chase));
}
for (const kind of ['cover','direct','flank','armed','easy','hard']) {
  const old = versus('old',kind);
  const diff = versus('normal',kind).map(r=>{
    const t = r.stats.A.kind===kind ? 'A' : 'B';
    const before = old.find(o=>o.seed===r.seed && o.stats[t].kind===kind);
    return [r.seed,Number(r.alternate>0)-Number(before.alternate>0)];
  });
  console.log(kind,'交替場率差（百分點）',estimate(diff));
}
for (const kind of ['normal','master','original']) {
  const seats = rows.flatMap(r=>Object.values(r.stats)).filter(t=>t.kind===kind);
  const us = seats.flatMap(s=>s.decisionUs).sort((a,b)=>a-b);
  console.log(kind,'決策數、P50/P95/P99/max μs',us.length,[.5,.95,.99,1].map(q=>us[Math.ceil(us.length*q)-1]));
}
