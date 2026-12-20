import { actionOf, arena, type Arena, type Choice, type Node, type Player, type Side } from './arena.ts';
import { fnv1a } from '../phase4/engine.ts';
import type { Bot, CtfConfig } from '../playtest/rules.ts';

// 研究候選：同一批合法落點，分別比較追逐、預測、矩陣保障和續局。
export const pilots = ['prior', 'reply', 'guard', 'two', 'duel'] as const;
type Pilot = typeof pilots[number];

function normalise(values: number[]) {
  const sum = values.reduce((a, b) => a + b, 0);
  return values.map(x => x / sum);
}
function softmax(values: number[], heat: number) {
  const best = Math.max(...values);
  return normalise(values.map(v => Math.exp((v - best) / heat)));
}

function matrix(pay: number[][], rounds: number) {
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

function plans(g: Arena, a: Side, b: Side) {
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

export function pilot(kind: Pilot, id: string, config: CtfConfig): Bot {
  let g: Arena, ours: ReturnType<typeof plans>, theirs: ReturnType<typeof plans>;
  const visits = new Map<number, number>();
  let lastOwner = 0;

  return ({ state: s }) => {
    const me = s.characters.find(c => c.id === id)!;
    if (!me.position || s.result) return { type: 'stay' };
    if (!g) {
      g = arena(s.map, config, me.team);
      ours = plans(g, g.us, g.them);
      theirs = plans(g, g.them, g.us);
    }
    const root = g.read(s);
    const { us, them } = g;
    const last = root.flag >= 0 ? root.flag : s.lastFlagSpawn ? g.key(s.lastFlagSpawn) : -1;
    const stage = ours.staging(last), otherStage = theirs.staging(last);
    if (lastOwner !== root.owner || !root.idle) visits.clear();
    lastOwner = root.owner;
    const mark = (n: Node) => n.me.pos * g.cells.length + n.foe.pos;
    const now = mark(root);
    visits.set(now, (visits.get(now) ?? 0) + 1);
    const random = fnv1a(id + ':' + s.round + ':' + now) / 2 ** 32;
    const late = config.regularMaxRounds - root.round;
    const overtime = late <= 0;

    function value(n: Node) {
      if (n.winner !== null) return n.winner * 200;
      const x = n.me, y = n.foe;
      const life = (p: Player) => p.down ? -12 * p.down : 8 * p.hp + 3 * p.shield -
        Number(p.cold) * 5 - (p.shots ? 2 : 0);
      const score = n.score - root.score - n.against + root.against;
      const pos = otherStage[y.pos]! - stage[x.pos]!;
      let v = score * 115 + (life(x) - life(y)) * (overtime ? 2 : 1);
      if (n.owner) {
        const safe = n.owner > 0 ? ours.escape(x, y) : theirs.escape(y, x);
        v += n.owner * safe;
        // 旗已離開射程時，比較下一旗的起跑點。
        if (safe > 75) v += pos * 2.1;
      } else if (n.flag >= 0) {
        const d1 = us.path[x.pos]!.dist[n.flag]! || 2;
        const d2 = them.path[y.pos]!.dist[n.flag]! || 2;
        const diff = Math.max(d2 + y.down, n.delay + 1) - Math.max(d1 + x.down, n.delay + 1);
        v += 7 * diff + 11 * Math.max(-2, Math.min(2, diff));
        if (d1 === 1 && !n.delay && (y.cold || x.shield || d2 > 2)) v += 28;
        if (d2 === 1 && !n.delay && (x.cold || y.shield || d1 > 2)) v -= 28;
      } else v += 5 * pos;
      return v;
    }

    // 跑旗、守旗和搶射的先驗機率。以落點計算，避免移射選項數壓過純移動。
    function prior(n: Node, own: boolean, choices: Choice[]) {
      const x = own ? n.me : n.foe, y = own ? n.foe : n.me;
      const a = own ? us : them, b = own ? them : us;
      const owner = own ? n.owner : -n.owner;
      const p = a.path[x.pos]!, q = b.path[y.pos]!;
      const before = n.flag >= 0 ? p.dist[n.flag]! : 0;
      const theirs = n.flag >= 0 ? q.dist[n.flag]! : 0;
      const ray = g.rays(x);
      return normalise(choices.map(c => {
        if (c.drop) return 0.01;
        const dest = a.path[c.to]!;
        const forward = n.flag >= 0 && dest.dist[n.flag]! < before;
        if (owner > 0) return dest.home < p.home ? 20 : c.walk < 0 ? 2 : 1;
        if (c.shot >= 0) {
          const aim = (at: number) => c.walk < 0 ? ray[at] === c.shot : g.next[c.to]![c.shot] === at;
          const scale = c.walk < 0 ? 1 : forward ? 0.7 : 0.3;
          if (!n.delay && theirs === 1 && aim(n.flag)) return 25 * scale;
          if (owner < 0 && q.moves.some(m => b.path[m.to]!.home < q.home && aim(m.to))) return 22 * scale;
          return scale * (aim(y.pos) ? 6 : 1.5);
        }
        if (n.flag >= 0 && !n.delay && before === 1 && c.to === n.flag) return 17;
        return forward ? 6 : c.walk < 0 ? 0.4 : 1;
      }));
    }

    function decide(n: Node, depth: number, top: boolean) {
      const moves = g.choices(n, true), replies = g.choices(n, false);
      const p = prior(n, true, moves), q = prior(n, false, replies);
      const enemy = replies.map(() => 0);
      const pay = moves.map((a, i) => replies.map((b, j) => {
        const child = g.resolve(n, a, b);
        const estimate = value(child);
        enemy[j]! -= estimate * p[i]!;
        let v = estimate;
        if (depth > 1 && child.winner === null && child.score === n.score && child.against === n.against) {
          v = 0.25 * estimate + 0.75 * decide(child, depth - 1, false).v;
        }
        if (top && child.owner === root.owner) v -= Math.min(20, (visits.get(mark(child)) ?? 0) * 3);
        return v;
      }));
      const predict = softmax(enemy, 3.5);
      const robust = kind === 'guard' || kind === 'duel';
      const eq = robust ? matrix(pay, top ? 32 : 10) : null;
      const prob = q.map((base, i) => kind === 'prior' ? base : kind === 'guard' ? eq!.q[i]! :
        (0.3 * base + 0.7 * predict[i]!) * (eq ? 0.5 : 1) + (eq ? 0.5 * eq.q[i]! : 0));
      const ev = pay.map(row => row.reduce((v, r, i) => v + prob[i]! * r, 0));
      let index = ev.indexOf(Math.max(...ev));
      let v = ev[index]!;
      if (kind === 'guard' && eq) {
        v = ev.reduce((sum, u, i) => sum + eq.p[i]! * u, 0);
        let draw = random;
        for (let i = 0; i < moves.length; i++) if ((draw -= eq.p[i]!) < 0) { index = i; break; }
      }
      return { v, move: moves[index]! };
    }
    const d = us.path[root.me.pos]!.dist[root.foe.pos]!;
    const depth = (kind === 'two' || kind === 'duel') && d <= 4 ? 2 : 1;
    return actionOf(decide(root, depth, true).move);
  };
}
