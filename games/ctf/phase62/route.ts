import type { Arena, Node } from './arena.ts';

// 把尚未揭示的下一旗視為公開候選的均勻分布。考慮得分後兩步能走到的最佳起點。
// 如果現在有足夠空間，就在對手最快也碰不到的路徑中選一個有利的得分格。
export function finish(g: Arena, n: Node, stage: number[], extra: number, elapsed = 0) {
  const { us, cells } = g;
  const p = n.me.pos, q = cells[n.foe.pos]!;
  const shortest = us.path[p]!.home;
  if (!shortest) return;
  const threshold = shortest + extra;
  const seen = new Set([p]);
  const queue = [{ pos: p, t: 0, first: -1 }];
  let choice = -1, best = Infinity;
  for (let i = 0; i < queue.length; i++) {
    const state = queue[i]!;
    const t = state.t + 1;
    for (const m of us.path[state.pos]!.moves) {
      const path = us.path[m.to]!;
      if (seen.has(m.to) || path.home + t > threshold) continue;
      const dest = cells[m.to]!;
      const gap = Math.abs(dest.x - q.x) + Math.abs(dest.y - q.y);
      if (gap <= t + elapsed - n.foe.down + Number(path.home > 0)) continue;
      seen.add(m.to);
      const first = state.t ? state.first : m.walk;
      if (path.home) queue.push({ pos: m.to, t, first });
      else {
        let ready = stage[m.to]!;
        for (const a of path.moves) for (const b of us.path[a.to]!.moves) ready = Math.min(ready, stage[b.to]!);
        const cost = t * 0.18 + (extra ? ready : 0);
        if (cost < best) {
          best = cost;
          choice = first;
        }
      }
    }
  }
  return us.path[p]!.moves.find(m => m.walk === choice);
}
