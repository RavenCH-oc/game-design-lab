import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { play } from './match.mjs';
import { groups, mean, quantile, read } from './summary.mjs';

const dir = process.argv[2];
const rows = read(join(dir,'matches.jsonl.gz'));
const run = JSON.parse(readFileSync(join(dir,'run.json')));
assert.equal(rows.length,run.games);
const pairs = groups(rows);
const save = (name, data, pretty = false) => writeFileSync(join(dir,name+'.json'),JSON.stringify(data,null,pretty?2:0)+'\n');
const sum = values => values.reduce((t,v)=>t+v,0);
const rounded = v => Number(v.toFixed(5));

// 雙尾 Clopper–Pearson。這裡每批最多 256 張圖，可直接對二項分布累加與二分反解。
function interval(k, n, tail) {
  function invert(last, target) {
    let lo = 0, hi = 1;
    for (let j = 0; j < 52; j++) {
      const p = (lo + hi) / 2;
      let cdf = 0, choose = 1;
      for (let i = 0; i <= last; i++) {
        cdf += choose * p ** i * (1-p) ** (n-i);
        choose *= (n-i) / (i+1);
      }
      if (cdf > target) lo = p;
      else hi = p;
    }
    return (lo+hi)/2;
  }
  return [k === 0 ? 0 : invert(k-1,1-tail), k === n ? 1 : invert(k,tail)];
}

function stats(games, self) {
  const n = games.length;
  const byMap = Object.values(Object.groupBy(games, x=>x.r.seed));
  assert(byMap.every(g=>g.length === (self ? 1 : 2) && (self || g[0].t !== g[1].t)));
  const maps = byMap.length;
  const wins = sum(games.map(x=>x.win)), draws = sum(games.map(x=>x.draw));
  const points = byMap.map(g=>sum(g.map(x=>x.win)));
  const some = points.filter(k=>k>=1).length, both = points.filter(k=>k===2).length;
  // 一張圖的兩場可任意相關。勝率為兩個二元圖級比例的平均，聯合覆蓋至少 95%。
  const low = interval(some,maps,.0125), high = interval(both,maps,.0125);
  const ci = self ? interval(wins,maps,.025) : low.map((x,i)=>(x+high[i])/2);
  const count = f => sum(games.map(x=>Number(f(x))));
  const avg = f => rounded(mean(games.map(f)));
  const max = f => Math.max(...games.map(f));
  const us = games.flatMap(x=>self ? x.me.decisionUs.concat(x.foe.decisionUs) : x.me.decisionUs).sort((a,b)=>a-b);
  const side = role => {
    const totals = {};
    for (const k of ['ground','ambushed','steals','converted','retaken','drops','droppedOnHit','shots','moveShots','blocked','revisits']) {
      totals[k] = count(x=>x[role][k]);
    }
    totals.repeatedGames = count(x=>x[role].revisits >= 3);
    totals.longChases = count(x=>x[role].maxChase >= 30);
    totals.maxChase = max(x=>x[role].maxChase);
    return totals;
  };
  return {
    maps, games:n, wins, draws, losses:n-wins-draws, winRate:rounded(wins/n), ci95:ci.map(rounded),
    ...(!self && { winsA:count(x=>x.t==='A' && x.win), winsB:count(x=>x.t==='B' && x.win),
      both, single:some-both, neither:maps-some }),
    goals:avg(x=>x.r.scores[x.t]), against:avg(x=>x.r.scores[x.u]), diff:avg(x=>x.diff),
    knockdowns:avg(x=>x.r.knockdowns[x.t]), rounds:avg(x=>x.r.rounds), overtime:count(x=>x.r.rounds>200),
    master:side('me'), rival:side('foe'), multi:count(x=>x.r.multi), maxExchanges:max(x=>x.r.maxExchanges),
    long:count(x=>x.r.maxScoreless>=30), quiet:count(x=>x.r.maxQuiet>=30), inert:count(x=>x.r.maxInert>=10),
    maxScoreless:max(x=>x.r.maxScoreless), maxQuiet:max(x=>x.r.maxQuiet), maxInert:max(x=>x.r.maxInert),
    decisionUs:{ count:us.length, mean:rounded(mean(us)), p50:quantile(us,.5), p95:quantile(us,.95), p99:quantile(us,.99), max:us.at(-1) },
  };
}

const report = {};
for (const [key,games] of pairs) {
  const [side,kind] = key.split('/');
  assert.equal(side,'master');
  const summary = stats(games,kind==='master');
  assert.equal(summary.maps,run.counts[kind]);
  report[kind] = summary;
}
const all = Array.from(pairs.values()).flat();
const times = all.flatMap(x=>x.foe.kind==='master'?x.me.decisionUs.concat(x.foe.decisionUs):x.me.decisionUs).sort((a,b)=>a-b);
save('summary',{ report, decisionUs:{ count:times.length, mean:rounded(mean(times)), p50:quantile(times,.5),
  p95:quantile(times,.95), p99:quantile(times,.99), max:times.at(-1) } },true);

function most(games, metric) {
  return games.toSorted((a,b)=> metric(b)-metric(a) || a.r.seed-b.r.seed || a.t.localeCompare(b.t))[0];
}
const hard = pairs.get('master/hard');
const selected = {
  win:most(hard.filter(x=>x.win), x=>x.diff),
  loss:most(hard.filter(x=>!x.win && !x.draw), x=>-x.diff),
  exchange:most(all,x=>x.r.maxExchanges),
  quiet:most(pairs.get('master/master'),x=>x.r.maxQuiet),
  drop:most(all.filter(x=>x.me.droppedOnHit && x.win),x=>x.me.droppedOnHit),
  chase:most(all,x=>x.foe.maxChase),
  route:most(all,x=>x.me.maxChase),
  expert:most(pairs.get('master/expert').filter(x=>!x.win && !x.draw),x=>-x.diff),
};
const counts = row => JSON.parse(JSON.stringify(row,(k,v)=>k==='decisionUs'?undefined:v));
for (const [name, game] of Object.entries(selected)) {
  if (!game) continue;
  const r = game.r;
  const { row,replay } = play(r.seed, r.stats.A.kind, r.stats.B.kind, true);
  assert.deepEqual(counts(r),counts(row));
  save(name,replay);
  console.log(name,r.id,r.scores,r.rounds,r.maxExchanges,r.maxQuiet);
}
