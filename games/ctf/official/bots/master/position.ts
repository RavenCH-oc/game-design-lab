import type { Arena, Node } from './arena.ts';
import type { plans } from './tactics.ts';

// 對兩方使用相同的特徵與參數。差值預測下一次計分歸屬。
export function positionFeatures(g: Arena, n: Node, own: boolean, plan: ReturnType<typeof plans>) {
  const x = own ? n.me : n.foe, y = own ? n.foe : n.me;
  const a = own ? g.us : g.them, b = own ? g.them : g.us;
  const p = a.path[x.pos]!, q = b.path[y.pos]!;
  const owner = own ? n.owner : -n.owner;
  const f = n.flag;
  const can = owner <= 0 && !x.down && !x.cold && !y.shield;
  const threat = !y.cold && !x.shield && !y.down && owner >= 0;
  const line = g.rays(y);
  const at = g.cells[x.pos]!, other = g.cells[y.pos]!;
  const dy = Math.abs(at.y - other.y);
  const dx = Math.abs(at.x - other.x);
  let free = 0, exits = 0;
  for (const m of p.moves) {
    if (m.to === y.pos || threat && (line[m.to]! >= 0 || q.moves.some(l => g.next[l.to]!.includes(m.to)))) continue;
    free++;
    if (a.path[m.to]!.home < p.home) exits++;
  }
  const dist = f < 0 ? 0 : p.dist[f]! || 2;
  const diff = f < 0 ? 0 : Math.max(q.dist[f]! || 2, n.delay + 1) - Math.max(dist, n.delay+1);
  const ahead = owner > 0 ? plan.escape(x,y) : 0;
  return [
    1, +!!n.delay, owner, +!!x.down, x.hp/3, +!!x.shield, +!!x.cold, +(x.shots % 3 === 2), +(x.shots > 0),
    Math.min(dx+dy,6)/6, Math.min(dx,5)/5, Math.min(dy,5)/5, +(dx*dy === 0), +(dx+dy === 1),
    p.home/8, +(p.home <= 1), Math.min(6,dist)/6, +(dist===1), Math.min(1,Math.max(-1,diff/3)),
    +(diff>0), +(diff>1), +(diff>2), +(f >= 0 && g.rays(x)[f]! >= 0 && can),
    +can, +(can && g.rays(x)[y.pos]! >= 0), +(threat && line[x.pos]! >= 0), free/4, exits/2,
    ahead/100, +(ahead>75), +(ahead>55), +(owner>0 && p.home<=1), owner*Math.min(n.idle/12,1),
    +(owner>0 && (a.team==='A' ? at.x < other.x : at.x > other.x)),
    +(x.hp===1), +(f >= 0 && p.dist[f] === 0),
  ];
}
