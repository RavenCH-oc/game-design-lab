import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fnv1a, nextRandom } from '../../games/ctf/core/random.ts';

const raw = name => gunzipSync(readFileSync(new URL('./raw/' + name + '.jsonl.gz', import.meta.url)))
  .toString().trimEnd().split('\n').map(JSON.parse);
const sum = (rows, f) => rows.reduce((n, row) => n + Number(f(row) ?? 0), 0);
const mean = (rows, f) => sum(rows, f) / rows.length;
const rate = (a, b) => b ? a / b : 0;
const pct = n => (100 * n).toFixed(1) + '%';
const num = n => n.toFixed(2);
const median = rows => {
  const sorted = [...rows].sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
};
const cold = r => sum(r.quiet.filter(q => q >= 30), n => n);
const firstReturns = r => r.flags.filter(x => x.first && x.first.id === x.final).length;
const firstCount = r => r.firstPickups.length;
const allActions = r => Object.values(r.actions).reduce((a, b) => a + b, 0);
const title = (name, headings) => [`## ${name}`, '', '| ' + headings.join(' | ') + ' |',
  '| ' + headings.map(() => '---').join(' | ') + ' |'];
const row = values => '| ' + values.join(' | ') + ' |';
const variants = ['EP', 'W', 'G', 'M', 'GM'];
const group = r => r.a === r.b ? (r.a === 'codex' ? 'Codex 自我' : '攻擊型自我') : '混合換邊';
const [dataset = 'formal'] = process.argv.slice(2);
const rows = raw(dataset);
const control = dataset === 'formal' ? raw('control') : [];
const groups = ['Codex 自我', '混合換邊', '攻擊型自我'];
const lines = [`# 第四輪${dataset === 'formal' ? '正式' : '探索'}資料附表`, '',
  `${rows.length} 場，AI 不合法或已知地形受阻 ${sum(rows, r => r.invalid + r.terrain)} 次。混合換邊保留 A／B 兩個方向；表中比率以對應欄的事件或回合加總為分母。`, ''];

for (const label of groups) {
  const by = variants.map(v => [v, rows.filter(r => r.v === v && group(r) === label)]);
  lines.push(...title(label, ['案', '場', '平均／中位回合', '到 200／平局', '長冷場', '持旗未前進', '原地射線全封／含卡位與複合全封',
    '每持旗回安全前進格', '首拾送回', '首得分者勝', '從 1:0／2:0／2:1 翻盤', '每百回槍／命中／擊倒／分', '盤面重訪']));
  for (const [v, xs] of by) {
    const s = f => sum(xs, f), rounds = s(r => r.rounds), carry = s(r => r.carry);
    const comeback = ['1:0', '2:0', '2:1'].map(k => `${s(r => r.milestones[k] && r.winner && r.winner !== r.milestones[k])}/${s(r => !!r.milestones[k])}`);
    lines.push(row([v, xs.length, `${num(rounds / xs.length)}／${median(xs.map(r => r.rounds))}`,
      `${s(r => r.rounds >= 200)}／${s(r => r.winner === null)}`, pct(rate(s(cold), rounds)), pct(rate(s(r => r.stalled), carry)),
      `${pct(rate(s(r => r.covered), carry))}／${pct(rate(s(r => r.robustCovered), carry))}`, num(rate(s(r => r.safeForward), carry)),
      pct(rate(s(firstReturns), s(firstCount))), `${s(r => r.points.length && r.points[0].team === r.winner)}/${s(r => r.points.length > 0)}`,
      comeback.join('／'), [s(r => r.shots.shoot.n + r.shots.moveShoot.n), s(r => r.shots.shoot.hit + r.shots.moveShoot.hit),
        s(r => r.knockdowns.A + r.knockdowns.B), s(r => r.points.length)].map(n => num(n * 100 / rounds)).join('／'),
      pct(rate(s(r => r.repeats), rounds))]));
  }
  lines.push('', ...title(label + '的選擇與交戰', ['案', '取樣決策', '有效行動', '單一有效／僅待命', '預判射擊機會／決策',
    '1 HP 可安全移動', '停留／純移動／原地射擊／複合', '同旗攻守交換／百回', '追擊攔旗／持旗回', '首撿即失旗',
    '近戰段平均／最長', '每百回攻擊／閃避／追擊／搶旗', '窄格站位／身體受阻每百回']));
  for (const [v, xs] of by) {
    const s = f => sum(xs, f), rounds = s(r => r.rounds), choices = s(r => r.choices.sample);
    const near = xs.flatMap(r => r.near);
    lines.push(row([v, choices, num(rate(s(r => r.choices.effective), choices)),
      `${pct(rate(s(r => r.choices.forced), choices))}／${pct(rate(s(r => r.choices.onlyWait), choices))}`,
      num(rate(s(r => r.choices.predictedShots), choices)), pct(rate(s(r => r.choices.lowHpEscape), s(r => r.choices.lowHp))),
      ['stay', 'move', 'shoot', 'moveShoot'].map(k => pct(rate(s(r => r.actions[k]), s(allActions)))).join('／'),
      num(s(r => r.roles) * 100 / rounds), pct(rate(s(r => r.intercepts), s(r => r.carry))),
      pct(rate(s(r => r.firstPickups.filter(p => p.immediateLoss).length), s(firstCount))),
      `${num(near.length ? mean(near, n => n) : 0)}／${Math.max(0, ...near)}`,
      ['attack', 'dodge', 'chase', 'pickup'].map(k => num(s(r => r.intent[k]) * 100 / rounds)).join('／'),
      `${num(s(r => r.narrow) * 100 / rounds)}／${num(s(r => r.body) * 100 / rounds)}`]));
  }
  lines.push('', ...title(label + '的移動射擊', ['案', '發射／提交', '移射命中／傷害', '原射命中／傷害', '只靠移射的傷害命中',
    '取消原因', '冷卻回合', '冷卻受傷／掉旗／位置差惡化', '相隔兩回合再發射']));
  for (const [v, xs] of by.filter(([v]) => v === 'M' || v === 'GM')) {
    const s = f => sum(xs, f), cool = s(r => r.cool);
    const cancelled = [...new Set(xs.flatMap(r => Object.keys(r.cancelled)))].sort()
      .map(k => k + ' ' + s(r => r.cancelled[k])).join('、');
    lines.push(row([v, `${s(r => r.shots.moveShoot.n)}/${s(r => r.actions.moveShoot)}`,
      `${pct(rate(s(r => r.shots.moveShoot.hit), s(r => r.shots.moveShoot.n)))}／${s(r => r.shots.moveShoot.damage)}`,
      `${pct(rate(s(r => r.shots.shoot.hit), s(r => r.shots.shoot.n)))}／${s(r => r.shots.shoot.damage)}`, s(r => r.extraHits),
      cancelled || '—', cool, [s(r => r.coolDamage), s(r => r.coolFlagLoss), s(r => r.coolPositionLoss)].join('／'),
      s(r => r.moveShootChains)]));
  }
  lines.push('');
}

lines.push(...title('AI 每次決策的成本', ['方案', '策略', '決策數', '平均／最慢 ms', '候選數', '剪枝後己／彼候選', '完整核心模擬／決策']));
for (const v of variants) for (const strategy of ['codex', 'attacker']) {
  const ts = rows.filter(r => r.v === v).flatMap(r => [r.a === strategy ? r.timing.A : null, r.b === strategy ? r.timing.B : null].filter(Boolean));
  const n = sum(ts, t => t.n), m = sum(ts, t => t.measured);
  lines.push(row([v, strategy, n, `${num(sum(ts, t => t.ms) / n)}／${num(Math.max(...ts.map(t => t.max)))}`,
    num(sum(ts, t => t.candidates) / n), m ? `${num(sum(ts, t => t.root) / m)}／${num(sum(ts, t => t.replies) / m)}` : '—',
    m ? num(sum(ts, t => t.simulations) / m) : '—']));
}
lines.push('', '歷史策略的候選欄為同局面 Codex 生成器清單。歷史攻擊型採規則式判斷，表中的候選是公開局面的參照數，其核心搜尋次數無量測。時間含同機併行負載與首次建表。', '');

lines.push(...title('成對比較與交互作用', ['對陣', '對比', '共同種子', '回合', '到 200（百分點）',
  '冷場（百分點）', '有效行動', '持旗安全前進格', '首拾送回（百分點）']));
const metrics = [r => r.rounds, r => 100 * (r.rounds >= 200), r => 100 * rate(cold(r), r.rounds),
  r => rate(r.choices.effective, r.choices.sample), r => rate(r.safeForward, r.carry), r => r.firstPickups.length
    ? 100 * firstReturns(r) / firstCount(r) : null];
const contrasts = [
  ['G − EP', ['G', 1], ['EP', -1]], ['M − EP', ['M', 1], ['EP', -1]], ['GM − G', ['GM', 1], ['G', -1]],
  ['GM − M', ['GM', 1], ['M', -1]], ['GM − G − M ＋ EP', ['GM', 1], ['G', -1], ['M', -1], ['EP', 1]],
  ['G − W', ['G', 1], ['W', -1]],
];
function estimate(values, key) {
  if (!values.length) return '—';
  let rng = fnv1a(key);
  const sampled = [];
  for (let j = 0; j < 2000; j++) {
    let score = 0;
    for (let i = 0; i < values.length; i++) {
      const next = nextRandom(rng);
      rng = next.rngState;
      score += values[Math.floor(next.value * values.length)];
    }
    sampled.push(score / values.length);
  }
  sampled.sort((a, b) => a - b);
  return `${num(mean(values, n => n))} [${num(sampled[50])}, ${num(sampled[1949])}]`;
}
for (const label of groups) {
  const bySeed = new Map();
  for (const r of rows.filter(r => group(r) === label)) {
    if (!bySeed.has(r.seed)) bySeed.set(r.seed, []);
    bySeed.get(r.seed).push(r);
  }
  for (const [name, ...terms] of contrasts) {
    const needed = label === '混合換邊' ? 2 : 1;
    const complete = [...bySeed.values()].filter(xs => terms.every(([v]) => xs.filter(r => r.v === v).length === needed));
    const scores = metrics.map((metric, i) => {
      const diffs = complete.flatMap(xs => {
        if (xs.some(r => terms.some(([v]) => v === r.v) && metric(r) === null)) return [];
        return [sum(terms, ([v, weight]) => weight * mean(xs.filter(r => r.v === v), metric))];
      });
      return estimate(diffs, label + name + i) + (diffs.length !== complete.length ? `（n=${diffs.length}）` : '');
    });
    lines.push(row([label, name, complete.length, ...scores]));
  }
}
lines.push('', '以種子成對重抽 2,000 次，括號為 95% 區間。混合種子先平均兩個座位。首拾送回的成對區間只納入所有對比方案都有首拾的種子。各對比未作多重校正。', '');

if (control.length) {
  assert.equal(control.length, 192);
  lines.push(...title('M 禁用移射的同策略對照', ['AI', '換邊交叉場', '可用方勝／禁用方勝／平', '交叉平均回合', '雙禁用平均回合', '雙方可用平均回合']));
  for (const id of ['codex', 'attacker']) {
    const sides = control.filter(r => r.a.startsWith(id) && r.a !== r.b);
    const active = sides.filter(r => r.winner === (r.a === id ? 'A' : 'B')).length;
    const draws = sides.filter(r => r.winner === null).length;
    const disabled = control.filter(r => r.a === id + '-control' && r.a === r.b);
    const enabled = raw('explore').filter(r => r.v === 'M' && r.a === id && r.b === id);
    lines.push(row([id, sides.length, `${active}／${sides.length - active - draws}／${draws}`, num(mean(sides, r => r.rounds)),
      num(mean(disabled, r => r.rounds)), num(mean(enabled, r => r.rounds))]));
  }
  lines.push('', '雙禁用與雙可用在探索種子配對。兩組策略都按 M 威脅建模，對手模型仍容許移射。此對照測試策略使用權。', '');
}

const maps = raw('maps');
lines.push(...title('地形獨立稽核', ['案', '稽核種子', '失敗', '平均／最多嘗試', '障礙密度', '合格旗點平均／最少',
  '旗到己方得分排', '替代多走', '最短路數', '窄格平均', '每格平均射擊落點']));
for (const v of ['EP', 'G']) {
  const ms = maps.filter(r => r.variant === v), valid = ms.filter(r => !r.error);
  const routes = valid.flatMap(r => r.flags.flatMap(f => Object.values(f.routes)));
  lines.push(row([v, ms.length, ms.length - valid.length, `${num(mean(ms, r => r.draws))}／${Math.max(...ms.map(r => r.draws))}`,
    pct(mean(valid, r => r.density)), `${num(mean(valid, r => r.flags.length))}／${Math.min(...valid.map(r => r.flags.length))}`,
    num(mean(routes, r => r.shortest)), num(mean(routes, r => r.alternativeGap)), num(mean(routes, r => r.shortestCount)),
    num(mean(valid, r => r.narrow)), num(mean(valid, r => r.shotPairsPerCell))]));
}
writeFileSync(new URL(dataset === 'formal' ? './tables.md' : './explore-tables.md', import.meta.url), lines.join('\n') + '\n');
