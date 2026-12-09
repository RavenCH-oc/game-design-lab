import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const url = path => new URL(path, import.meta.url);
const rows = readFileSync(url('./raw/matches.jsonl'), 'utf8').trimEnd().split('\n').map(JSON.parse);
const selection = JSON.parse(readFileSync(url('./raw/selection.json')));
const run = JSON.parse(readFileSync(url('./raw/execution.json')));
assert.equal(rows.length, run.completeGames);
assert.equal(rows.length, selection.candidate ? 88 : 80);
const n = (xs, f) => xs.reduce((a, b) => a + Number(f(b) ?? 0), 0);
const pct = (a, b) => b ? (100 * a / b).toFixed(1) + '%' : '—';
const per = (a, b) => (100 * a / b).toFixed(1);
const median = xs => {
  const a = xs.toSorted((x, y) => x - y);
  return (a[Math.floor(a.length / 2)] + a[Math.floor((a.length - 1) / 2)]) / 2;
};
const table = values => '| ' + values.join(' | ') + ' |';
const lines = ['# Phase 4.1 小樣本統計', '', `完整對局 ${rows.length} 場。表中比率按分子與分母合計；每百回合碰撞以受阻角色計，同回合兩人彈回計兩次。`, ''];
for (const group of ['primary', 'mixed', 'holdout']) {
  const subset = rows.filter(r => r.group === group);
  if (!subset.length) continue;
  lines.push('## ' + ({ primary: '主要配對', mixed: '混合換邊', holdout: '保留種子' })[group], '');
  const headings = ['案', '場', '平均／中位回合', '到 200', '長冷場', '碰撞／百回', '最長同格', '重訪', '首拾送回', '首得分勝',
    '分／傷害命中／擊倒每百回', '有效行動'];
  lines.push(table(headings), table(headings.map(() => '---')));
  const groups = [...new Set(subset.map(x => x.v))].map(v => [v, subset.filter(r => r.v === v)]);
  for (const [v, rs] of groups) {
    const s = f => n(rs, f), r = s(x => x.rounds), flags = rs.flatMap(x => x.flags).filter(f => f.first), choices = rs.flatMap(x => x.choices);
    lines.push(table([v, rs.length, (r / rs.length).toFixed(1) + '／' + median(rs.map(x => x.rounds)), s(x => x.rounds >= 200),
      pct(s(x => x.cold), r), per(s(x => x.collision), r), Math.max(...rs.map(x => x.longest)), pct(s(x => x.repeats), r),
      `${n(flags, f => f.first === f.end)}/${flags.length}`, `${s(x => x.winner && x.points[0] === x.winner ? 1 : 0)}/${s(x => x.points.length > 0)}`,
      [s(x => x.points.length), s(x => x.hits), s(x => x.kos)].map(q => per(q, r)).join('／'), (n(choices, x => x) / choices.length).toFixed(2)]));
  }
  lines.push('');
  const moves = ['案', '純移／原射', '移射發射／提交', '移射命中／發射', '碰撞後短射／傷害命中', '取消原因', '優先權總／搶旗',
    '優先權使用方首拾送回', '領先側使用／搶旗', '非優先方預射反制', '先有權方勝／A 勝'];
  lines.push(table(moves), table(moves.map(() => '---')));
  for (const [v, rs] of groups) {
    const sum = f => n(rs, f), act = sum(x => Object.values(x.actions).reduce((a, b) => a + b, 0));
    const uses = rs.flatMap(r => r.priorityUses), firstWithPriority = rs.flatMap(r => r.flags).filter(f => f.used && f.first);
    const leading = uses.filter(e => e.scoreBefore[e.winner] > e.scoreBefore[e.next]);
    const cancels = [...new Set(rs.flatMap(r => Object.keys(r.msCancelled)))].map(k => k + ' ' + sum(x => x.msCancelled[k])).join('、');
    lines.push(table([v, pct(sum(x => x.actions.move), act) + '／' + pct(sum(x => x.actions.shoot), act),
      `${sum(x => x.msShots)}/${sum(x => x.actions.moveShoot)}`, pct(sum(x => x.msHits), sum(x => x.msShots)),
      `${sum(x => x.blockedShot)}／${sum(x => x.blockedHit)}`, cancels || '—',
      `${uses.length}／${n(uses, e => e.atFlag)}`, `${n(firstWithPriority, f => f.first === f.end)}/${firstWithPriority.length}`,
      `${leading.length}／${n(leading, e => e.atFlag)}`, sum(x => x.priorityCounters.length),
      `${rs.some(x => x.initialPriority) ? sum(x => x.initialPriority === x.winner && x.winner !== null) : '—'}／${sum(x => x.winner === 'A')}`]));
  }
  lines.push('');
}
lines.push('## 配對差值', '', table(['群組', '對比', '平均回合差', '較短／較長／相同（場）', '碰撞／百回平均場差']),
  table(Array(5).fill('---')));
for (const [group, a, b] of [
  ['primary', 'EP-N', 'EP'], ['primary', 'M', 'EP-N'],
  ...['primary', 'mixed'].flatMap(g => ['MC1', 'MC2', 'MC3'].map(v => [g, v, 'M'])),
  ...(selection.candidate ? [['holdout', selection.candidate, 'M']] : []),
]) {
  const pairs = rows.filter(r => r.group === group && r.v === a).map(r =>
    [r, rows.find(s => s.group === group && s.v === b && s.seed === r.seed && s.a === r.a && s.b === r.b)]);
  const diff = pairs.map(([x, y]) => x.rounds - y.rounds);
  lines.push(table([group, a + ' − ' + b, (n(diff, x => x) / diff.length).toFixed(1),
    [n(diff, x => x < 0), n(diff, x => x > 0), n(diff, x => x === 0)].join('／'),
    (n(pairs, ([x, y]) => 100 * (x.collision / x.rounds - y.collision / y.rounds)) / pairs.length).toFixed(1)]));
}
lines.push('', '混合對陣同種子交換策略，優先權仍照出生側。勝場不含平局。長冷場定義沿用連續至少 30 回合無分、無擊倒。有效行動取第 8、16、24 回合雙方在場的一回合矩陣。優先方預射反制欄只計對手以原地射擊打掉優先方本回合撿起的旗。');
writeFileSync(url('./tables.md'), lines.join('\n') + '\n');
