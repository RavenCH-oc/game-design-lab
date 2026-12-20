import type { Arena, Player, Side } from './arena.ts';

export function normalise(values: number[]) {
  const sum = values.reduce((a, b) => a + b, 0);
  return values.map(x => x / sum);
}
export function softmax(values: number[], heat: number) {
  const best = Math.max(...values);
  return normalise(values.map(v => Math.exp((v - best) / heat)));
}

export function matrix(pay: number[][], rounds: number) {
  const x = pay.map(() => 0), y = pay[0]!.map(() => 0);
  const xSum = x.slice(), ySum = y.slice();
  for (let k = 1; k <= rounds; k++) {
    const p = normalise(x.some(Boolean) ? x : x.map(() => 1));
    const q = normalise(y.some(Boolean) ? y : y.map(() => 1));
    const u = x.map(() => 0), v = y.map(() => 0);
    let avg = 0;
    for (let i = 0; i < p.length; i++) {
      const row = pay[i]!;
      for (let j = 0; j < q.length; j++) {
        u[i]! += row[j]! * q[j]!;
        v[j]! += row[j]! * p[i]!;
      }
      avg += u[i]! * p[i]!;
    }
    for (let i = 0; i < p.length; i++) {
      x[i] = Math.max(0, x[i]! + u[i]! - avg);
      xSum[i]! += k * p[i]!;
    }
    for (let j = 0; j < q.length; j++) {
      y[j] = Math.max(0, y[j]! + avg - v[j]!);
      ySum[j]! += k * q[j]!;
    }
  }
  return { p: normalise(xSum), q: normalise(ySum) };
}

export function plans(g: Arena, a: Side, b: Side) {
  const stages = new Map<number, number[]>();
  // 估計搶不到本旗時的佔位，只使用公開可出的格子。
  function staging(last: number) {
    let costs = stages.get(last);
    if (!costs) {
      const possible = g.flags.filter(f => f !== last);
      costs = a.path.map(p => possible.reduce((s, f) => s + p.dist[f]!, 0) / possible.length);
      stages.set(last, costs);
    }
    return costs;
  }
  const exits = a.path.map(p => p.moves.filter(m => a.path[m.to]!.home < p.home));
  const gaps = b.path.map(() => new Int16Array(a.path.length).fill(-999));
  // 在各條最短路線中，選追兵最晚能接觸的一條。抵達底線當下已先計分。
  function margin(i: number, j: number): number {
    const row = gaps[j]!;
    if (row[i] !== -999) return row[i]!;
    if (!a.path[i]!.home) return 30;
    let best = -30;
    for (const m of exits[i]!) best = Math.max(best, margin(m.to, j) - 1);
    return row[i] = Math.min(best, b.path[j]!.dist[i]!);
  }
  function escape(p: Player, q: Player) {
    const i = p.pos, j = q.pos;
    const home = a.path[i]!.home;
    if (!home) return 99;
    let best = -30;
    for (const m of exits[i]!) {
      if (m.to === j && !q.down) continue;
      if (home === 1) return 99;
      let gap = margin(m.to, j) + q.down;
      if (gap <= 2 && (q.cold || p.shield)) gap = 2.4;
      best = Math.max(best, gap);
    }
    if (best > 2.5) return 96 - 1.2 * home;
    if (best > 2) return 68 - 2 * home;
    if (best === 2) return 56 - 2 * home;
    if (best === 1) return 35 - 2 * home;
    return 21 - 2 * home;
  }
  return { staging, escape, exits };
}
