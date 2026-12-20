import { fnv1a } from '../phase4/engine.ts';
import type { Bot, CtfConfig } from '../playtest/rules.ts';
import { arena, actionOf, type Arena, type Node, type Player } from './arena.ts';
import { matrix, normalise, plans } from './tactics.ts';
import { forecast, predict } from './features.ts';
import { positionFeatures } from './position.ts';
import { fit12, goal12 } from './weights.ts';
import { finish } from './route.ts';

export const rivals = ['fiber', 'sieve', 'shield', 'tree', 'press', 'dash'];

// 同一層中，多種射向、未命中或碰撞常有相同的公開後果。
function key(n: Node) {
  const code = (x: Player) =>
    ((((x.pos * 4 + x.hp) * 4 + (x.shots ? x.shots % 3 + 1 : 0)) * 2 + Number(x.cold)) * 3 + x.down) * 3 + x.shield;
  const flag = n.owner ? n.owner + 1 : n.flag + 4;
  return ((code(n.me) * 36000 + code(n.foe)) * 128 + flag) * 256 + n.idle;
}

function mix(pay: number[][], q: number[], risk: number, iterations: number) {
  const joint = pay.map(row => {
    const avg = row.reduce((a, x, i) => a + x * q[i]!, 0);
    return row.map(x => (1 - risk) * avg + risk * x);
  });
  const eq = matrix(joint, iterations);
  const value = joint.reduce((s, row, i) => s + eq.p[i]! * row.reduce((v, x, j) => v + eq.q[j]! * x, 0), 0);
  return { value, p: eq.p };
}

export function master(kind: string, id: string, config: CtfConfig): Bot {
  const full = kind === 'fiber';
  const deep = kind === 'tree';
  const width = kind === 'dash' ? 2 : 4;
  const guard = ['shield','tree','press'].includes(kind);
  let g: Arena, ours: ReturnType<typeof plans>, theirs: ReturnType<typeof plans>;
  let previous: Node | undefined;
  const visits = new Map<number, number>(), route = new Map<number, number>();
  let still = 0;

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
    const mark = (n: Node) => n.me.pos * g.cells.length + n.foe.pos;
    const now = mark(root);
    if (!previous || previous.owner !== root.owner || !root.idle || previous.round + 1 !== root.round) {
      visits.clear();
      route.clear();
    }
    still = previous && previous.round + 1 === root.round && mark(previous) === now && previous.owner === root.owner &&
      previous.flag === root.flag && previous.me.hp === root.me.hp && previous.foe.hp === root.foe.hp ? still + 1 : 0;
    previous = root;
    visits.set(now, (visits.get(now) ?? 0) + 1);
    route.set(root.me.pos, (route.get(root.me.pos) ?? 0) + 1);
    const random = fnv1a(id + ':' + root.round + ':' + now) / 2 ** 32;
    const late = config.regularMaxRounds - root.round;
    if (root.owner === 1) {
      const go = finish(g, root, stage, root.score >= config.winningScore - 1 || late < 20 ? 0 : Math.max(0, 9 - root.idle));
      if (go) return actionOf(go);
    }
    const dist = (n: Node) => {
      const a = g.cells[n.me.pos]!, b = g.cells[n.foe.pos]!;
      return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    };
    const near = !root.foe.down && dist(root) <= 4;
    const life = (p: Player) => p.down ? -12 * p.down : 8 * p.hp + 3 * p.shield -
      Number(p.cold) * 5 - (p.shots ? 2 : 0);
    const estimates = [new Map<number, number>(), new Map<number, number>(), new Map<number, number>()];
    const solved = [new Map<number, number>(), new Map<number, number>(), new Map<number, number>()];
    function value(n: Node) {
      if (n.winner !== null) return n.winner * 220;
      const x = n.me, y = n.foe;
      const score = n.score - root.score - n.against + root.against;
      const pos = otherStage[y.pos]! - stage[x.pos]!;
      const lifeDiff = life(x) - life(y);
      if (score || !n.owner && n.flag < 0) return 130 * score + lifeDiff + (score ? 1.3 : 5) * pos;
      const cache = estimates[n.round - root.round - 1]!;
      const k = key(n);
      const known = cache.get(k);
      if (known !== undefined) return known;
      let v = lifeDiff;
      if (n.owner) {
        const safe = n.owner > 0 ? ours.escape(x, y) : theirs.escape(y, x);
        const carrier = n.owner > 0 ? us.path[x.pos]! : them.path[y.pos]!;
        v += n.owner * (safe - 2.4 * carrier.home);
        if (safe > 75) v += pos * 1.3;
      } else {
        const d1 = us.path[x.pos]!.dist[n.flag]! || 2;
        const d2 = them.path[y.pos]!.dist[n.flag]! || 2;
        const diff = Math.max(d2 + y.down, n.delay + 1) - Math.max(d1 + x.down, n.delay + 1);
        v += 7 * diff + 11 * Math.max(-2, Math.min(2, diff));
        if (d1 === 1 && !n.delay && (y.cold || x.shield || d2 > 2)) v += 28;
        if (d2 === 1 && !n.delay && (x.cold || y.shield || d1 > 2)) v -= 28;
      }
      if (near) {
        const z = predict(positionFeatures(g,n,true,ours), goal12) - predict(positionFeatures(g,n,false,theirs), goal12);
        v = 0.16 * v + 84 * Math.tanh(0.5 * z);
      }
      if (late < 10 && root.score === root.against) v += 1.25 * lifeDiff + 35 * (n.kos - root.kos);
      cache.set(k,v);
      return v;
    }

    function decide(n: Node, ply: number) {
      const moves = g.choices(n, true), replies = g.choices(n, false);
      const base = forecast(g, n, replies, fit12);
      if (!ply && still) {
        const stale = Math.min(0.85, still * 0.36);
        for (let i = 0; i < base.length; i++) base[i] = (1 - stale) * base[i]! + Number(!i) * stale;
      }
      const expand = near && (!ply || deep && ply === 1 && n.owner !== root.owner && dist(n) <= 2);
      const rank = expand ? base.map((_, i) => i).sort((i,j) => base[j]! - base[i]!).slice(0, ply ? 2 : width) : [];
      const pay = moves.map(a => replies.map((b, j) => {
        const child = g.resolve(n, a, b);
        let v = value(child);
        if (child.winner !== null || child.score !== n.score || child.against !== n.against) return v;
        if (expand && (full || rank.includes(j))) {
          const memo = solved[ply]!;
          const k = key(child);
          let future = memo.get(k);
          if (future === undefined) {
            future = decide(child, ply + 1).value;
            memo.set(k,future);
          }
          v = 0.25 * v + 0.75 * future;
        }
        if (!ply) {
          if (child.owner === root.owner) {
            v -= Math.min((visits.get(mark(child)) ?? 0) * 4, 36);
            if (child.owner > 0) v -= Math.min(32, 4 * (route.get(child.me.pos) ?? 0));
            if (still && mark(child) === now) v -= Math.min(50, 7 * still);
          }
          if (guard && !n.delay && n.flag >= 0 && a.to === n.flag && a.walk >= 0 &&
            !n.me.shield && !n.foe.cold && !n.foe.down && g.rays(n.foe)[n.flag]! >= 0) v -= 17;
          if (kind === 'press' && root.owner < 0 && root.idle > 9 && child.owner < 0) {
            v -= Math.min(15, root.idle - 9) * Math.min(4, dist(child));
          }
        }
        return v;
      }));
      const { value: v, p } = mix(pay, base, 0.4, ply ? 8 : 32);
      return { value: v, p, moves };
    }
    const { p, moves } = decide(root,0);
    const weights = normalise(p.map(v => v < 0.02 ? 0 : v));
    let draw = random;
    for (let i = 0; i < moves.length; i++) if ((draw -= weights[i]!) < 0) return actionOf(moves[i]!);
    return actionOf(moves[p.indexOf(Math.max(...p))]!);
  };
}
