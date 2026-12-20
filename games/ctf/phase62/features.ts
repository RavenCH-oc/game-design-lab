import type { Arena, Choice, Node } from './arena.ts';
import { softmax } from './tactics.ts';

export function forecast(g: Arena, n: Node, choices: Choice[], model: { h: number; d: number; weights: number[] }) {
  return softmax(actionFeatures(g, n, false, choices).map(features => predict(features, model)), 1);
}

export function predict(features: number[], model: { h: number; d: number; weights: number[] }) {
  const { h, d, weights: w } = model;
  let z = 0;
  for (let j = 0; j < h; j++) {
    let a = 0;
    for (let l = 0; l < d; l++) a += w[j*d+l]! * features[l]!;
    z += w[h*d+j]! * (a > 0 ? a : 0.05*a);
  }
  return z;
}

// 從行動方的相對角度編碼。只用可達性、射線與公開狀態，不含名稱、絕對座標或種子。
export function actionFeatures(g: Arena, n: Node, own: boolean, choices: Choice[]) {
  const x = own ? n.me : n.foe, y = own ? n.foe : n.me;
  const a = own ? g.us : g.them, b = own ? g.them : g.us;
  const p = a.path[x.pos]!, q = b.path[y.pos]!;
  const owner = own ? n.owner : -n.owner, f = n.flag;
  const has = f >= 0;
  const near = (d: number) => Math.max(0, 1 - 0.25 * d);
  const from = has ? p.dist[f]! : 0, other = has ? q.dist[f]! : 0;
  const advance = q.moves.filter(m => owner < 0 ? b.path[m.to]!.home < q.home :
    has && b.path[m.to]!.dist[f]! < other);
  const gun = owner >= 0 && !y.cold && !x.shield;
  const line = g.rays(y);
  const fire = g.rays(x);
  const approach = (i: number) => Math.min(5, Math.abs(g.cells[i]!.x - g.cells[y.pos]!.x) +
    Math.abs(g.cells[i]!.y - g.cells[y.pos]!.y));
  const man = approach(x.pos);
  return choices.map(c => {
    const z = a.path[c.to]!;
    const aim = (i: number) => c.shot >= 0 && (c.walk < 0 ? fire[i] === c.shot : g.next[c.to]![c.shot] === i);
    const move = c.walk >= 0;
    const step = has ? z.dist[f]! : 0;
    const ahead = p.home - z.home;
    const targets = q.moves.filter(m => aim(m.to));
    return [
      1, owner, +has, +!!n.delay, near(from), near(other), near(man), +!!x.cold, +!!y.cold,
      +(x.hp === 1), +(y.hp === 1), +(x.shots > 0), +(x.shots % 3 === 2), +(y.shots > 0),
      +move, +(c.shot >= 0), +(move && c.shot >= 0), +c.drop, +(c.shot < 0 && !move && !c.drop),
      ahead, from - step, +(has && !step && move), +(has && step === 1), +(z.home === 0),
      man - approach(c.to), +(c.to === y.pos), +q.moves.some(m => m.to === c.to),
      +(gun && line[c.to]! >= 0), +(gun && q.moves.some(m => g.next[m.to]!.includes(c.to))),
      +aim(y.pos), +advance.some(m => aim(m.to)), +(has && other === 1 && aim(f)),
      targets.length * 0.5, +(owner > 0 && ahead > 0), +(owner < 0 && aim(y.pos)),
      +(gun && has && line[f]! >= 0), +(y.shots % 3 === 2), +(owner > 0 && y.cold),
      +(has && from === 1), +(has && other === 1), +(x.hp > y.hp), +(p.home <= 1 || q.home <= 1),
    ];
  });
}
