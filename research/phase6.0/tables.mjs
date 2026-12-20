import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
assert(dir, '用法：tables.mjs 評測輸出目錄');
const run = JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8'));
const rows = readFileSync(join(dir, 'matches.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
const { kinds, seeds } = run;
const teams = ['A', 'B'];
assert.equal(rows.length, seeds.length * kinds.length ** 2);
assert.equal(new Set(rows.map(row => row.id)).size, rows.length);
const mean = nums => (nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2);
const results = (rows, a) => {
  let wins = 0, losses = 0, draws = 0;
  for (const r of rows) {
    if (!r.result.winner) draws++;
    else if (r.stats[r.result.winner].kind === a) wins++;
    else losses++;
  }
  return [wins, losses, draws].join('/');
};
const perSide = (pair, a, b, metric) => {
  if (a === b) return mean(pair.flatMap(r => teams.map(t => metric(r, t))));
  return [a, b].map(kind => mean(pair.map(r => metric(r, r.stats.A.kind === kind ? 'A' : 'B')))).join(' / ');
};

console.log('# GS AI 正式評測附表\n');
console.log('非自戰列採同一種子換邊，勝負平由左側策略視角計。自戰列的兩欄勝場分別為藍方及紅方，雙方平均合列。');
console.log('旗數為命中後接手及因傷失旗，地面拾取和主動放旗不計。無分和冷場兩欄為達門檻的場數。\n');
console.log('| 策略對戰 | 場數 | 勝/負/平 | 平均得分 | 平均奪旗 | 平均失旗 | 平均擊倒 | 平均回合 | ≥30 回無分 | ≥30 回冷場 | 進延長 |');
console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
for (const [i, a] of kinds.entries()) for (const b of kinds.slice(i)) {
  const pair = rows.filter(r => (r.stats.A.kind === a && r.stats.B.kind === b) ||
    (r.stats.B.kind === a && r.stats.A.kind === b));
  for (const seed of seeds) assert.equal(pair.filter(r => r.seed === seed).length, a === b ? 1 : 2);
  const wld = a === b ? ['A', 'B', null].map(team => pair.filter(r => r.result.winner === team).length).join('/') : results(pair, a);
  const columns = [
    a + ' × ' + b, pair.length, wld,
    perSide(pair, a, b, (r, t) => r.scores[t]),
    perSide(pair, a, b, (r, t) => r.stats[t].steals),
    perSide(pair, a, b, (r, t) => r.stats[t].losses),
    perSide(pair, a, b, (r, t) => r.knockdowns[t]),
    mean(pair.map(r => r.rounds)), pair.filter(r => r.maxScoreless >= 30).length,
    pair.filter(r => r.maxQuiet >= 30).length, pair.filter(r => r.rounds > run.config.regularMaxRounds).length,
  ];
  console.log('| ' + columns.join(' | ') + ' |');
}

console.log('\n## 策略總計\n');
console.log('下表排除自戰，各策略對手分布相同。移射及移射傷害按實際發射計，受阻取消不計入發射。耗時以所有在場決策合併排序的 nearest rank 計算，單位毫秒。\n');
console.log('| 策略 | 勝/負/平 | 平均撿旗（含奪旗） | 平均受阻 | 平均等待 | 移射傷害/發射 | 決策次數 | P50 | P95 | P99 | 最大 |');
console.log('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
for (const kind of kinds) {
  const played = rows.filter(r => r.stats.A.kind !== r.stats.B.kind && teams.some(t => r.stats[t].kind === kind));
  const stats = played.map(r => r.stats[r.stats.A.kind === kind ? 'A' : 'B']);
  const timing = stats.flatMap(s => s.decisionUs).sort((a, b) => a - b);
  const percentile = p => (timing[Math.ceil(timing.length * p) - 1] / 1000).toFixed(3);
  const sum = key => stats.reduce((acc, s) => acc + s[key], 0);
  const columns = [
    kind, results(played, kind), mean(stats.map(s => s.pickups)), mean(stats.map(s => s.blocked)), mean(stats.map(s => s.stays)),
    sum('moveShotHits') + '/' + sum('moveShots'), timing.length,
    ...[0.5, 0.95, 0.99, 1].map(percentile),
  ];
  console.log('| ' + columns.join(' | ') + ' |');
}

if (['tune', 'validation', 'trial', 'final'].includes(run.group)) {
  console.log('\n## 命中奪旗後的結果（排除自戰）\n');
  console.log('| 策略 | 奪旗 | 同次持有得分 | 下一回合被反搶 |');
  console.log('| --- | ---: | ---: | ---: |');
  for (const kind of kinds) {
    const sides = rows.filter(r => r.stats.A.kind !== r.stats.B.kind)
      .flatMap(r => Object.values(r.stats)).filter(side => side.kind === kind);
    const counts = ['steals', 'converted', 'retaken'].map(key => sides.reduce((n, side) => n + side[key], 0));
    console.log('| ' + [kind, ...counts].join(' | ') + ' |');
  }
}

console.log('\n## 全場異常與長局\n');
for (const [label, matches] of [
  ['至少 30 回連續無分', rows.filter(r => r.maxScoreless >= 30)],
  ['至少 30 回無得分、拾旗或傷害', rows.filter(r => r.maxQuiet >= 30)],
  ...(rows[0].maxInert === undefined ? [] : [['至少 30 回雙方都未成功移動、開火、得分、拾旗或放旗', rows.filter(r => r.maxInert >= 30)]]),
  ['全場零發射', rows.filter(r => r.stats.A.shots + r.stats.B.shots === 0)],
  ['無人得分', rows.filter(r => r.scores.A + r.scores.B === 0)],
  ['進入延長', rows.filter(r => r.rounds > run.config.regularMaxRounds)],
  ['平局', rows.filter(r => r.result.winner === null)],
]) console.log('- ' + label + ' ' + matches.length + '/' + rows.length);
