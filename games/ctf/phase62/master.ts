import { fnv1a } from '../phase4/engine.ts';
import type { Bot, CtfConfig } from '../playtest/rules.ts';
import { arena, actionOf, type Arena, type Node, type Player } from './arena.ts';
import { matrix, normalise, plans } from './tactics.ts';
import { forecast, predict } from './features.ts';
import { positionFeatures } from './position.ts';
import { fit12, goal12 } from './weights.ts';
import { tactics, finishing } from './advanced.ts';
import { finish } from './route.ts';

const lateGroup = ['surge', 'catch', 'wake', 'prize', 'dart'];
const test = ['arc','lock','play','edge','brisk'];
const endings = ['clock','survive','sprint'];
const pool = ['pivot', 'hybrid', 'tempo', 'peak', 'open', 'range', ...lateGroup, ...test, ...endings];
const extra = ['sense', 'aware', 'judge', 'twice', 'fuse', 'bayes', ...pool];
export const rivals = ['fiber', 'sieve', 'shield', 'tree', 'press', 'dash', ...extra];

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
  const current = extra.includes(kind);
  const improve = pool.includes(kind);
  const better = kind !== 'sense' && kind !== 'judge' && kind !== 'tempo' && kind !== 'brisk' && current;
  const updated = kind !== 'sense' && kind !== 'aware' && current;
  const both = ['fuse','bayes','pivot','hybrid','open','range', ...lateGroup, ...test, ...endings].includes(kind) && kind !== 'brisk';
  let share = 0.5;
  let seen: { turn: number; keys: string[]; base: number[]; advanced: number[] } | undefined;
  let attempted = -1;
  function record(n: Node) {
    return [n.me.pos,n.me.hp,n.foe.pos,n.foe.hp,n.foe.shots,+n.foe.cold,n.owner].join('/');
  }
  const full = kind === 'fiber';
  const deep = kind === 'tree';
  const width = current ? 3 : kind === 'dash' ? 2 : 4;
  const guard = improve || ['shield','tree','press'].includes(kind);
  let g: Arena, ours: ReturnType<typeof plans>, theirs: ReturnType<typeof plans>;
  let previous: Node | undefined;
  const visits = new Map<number, number>(), route = new Map<number, number>();
  let still = 0, quiet = 0;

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
    const last = (improve ? root.delay : root.flag >= 0) ? root.flag : s.lastFlagSpawn ? g.key(s.lastFlagSpawn) : -1;
    const stage = ours.staging(last), otherStage = theirs.staging(last);
    const mark = (n: Node) => n.me.pos * g.cells.length + n.foe.pos;
    const now = mark(root);
    if (seen && seen.turn === root.round) {
      const obs = record(root);
      const mass = (p: number[]) => p.reduce((v,t,i) => v + (seen!.keys[i] === obs ? t : 0), 0);
      const p = share * (mass(seen.advanced) + 0.02);
      const q = (1-share) * (mass(seen.base) + 0.02);
      share = 0.04 + 0.92 * p / (p+q);
    }
    seen = undefined;
    if (!previous || previous.owner !== root.owner || !root.idle || previous.round + 1 !== root.round) {
      visits.clear();
      route.clear();
    }
    still = previous && previous.round + 1 === root.round && mark(previous) === now && previous.owner === root.owner &&
      previous.flag === root.flag && previous.me.hp === root.me.hp && previous.foe.hp === root.foe.hp ? still + 1 : 0;
    quiet = previous && previous.round + 1 === root.round && previous.owner === root.owner &&
      previous.me.hp === root.me.hp && previous.foe.hp === root.foe.hp ? quiet + 1 : 0;
    previous = root;
    const contested = still && attempted !== root.me.pos && attempted !== root.foe.pos ? attempted : -1;
    attempted = -1;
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
        const xFeatures = positionFeatures(g,n,true,ours), yFeatures = positionFeatures(g,n,false,theirs);
        const goal = updated ? finishing : goal12;
        let z = predict(xFeatures, goal) - predict(yFeatures, goal);
        if (both && kind !== 'hybrid' && !lateGroup.includes(kind) && !test.includes(kind) && !endings.includes(kind)) z = share*z + (1-share)*(predict(xFeatures, goal12) - predict(yFeatures, goal12));
        v = 0.16 * v + 84 * Math.tanh(0.5 * z);
      }
      if (endings.includes(kind) && late < 14) {
        const left = config.regularMaxRounds - n.round;
        if (left <= 0) {
          v = 0.75 * v + 1.6 * lifeDiff;
        } else {
          const ours = us.path[x.pos]!, other = them.path[y.pos]!;
          const lead = n.score - n.against;
          const eta = n.owner > 0 ? ours.home : n.owner < 0 ? other.home :
            Math.min(ours.dist[n.flag]! || 2,other.dist[n.flag]! || 2) + us.path[n.flag]!.home;
          if (kind !== 'survive' && !lead && eta > left && Math.min(ours.home,other.home) > left) v *= 0.12;
          if (!lead) {
            v += 1.3 * lifeDiff + 95 * Math.sign(n.kos);
            if (n.kos <= 0 && left <= 6 && eta > left) v -= Math.min(5,dist(n)) * 4;
          }
          if (kind !== 'survive' && n.owner) {
            v += n.owner * Math.min(40, Math.max(-60, (left - eta + 1) * 10));
            if (lead && lead * n.owner < 0 && eta > left) v += Math.sign(lead) * 70;
          }
          if (kind === 'sprint' && lead <= 0 && n.owner === 1) v -= Math.min(75, ours.home * 9);
        }
        v = Math.max(-175,Math.min(175,v));
      } else if (late < 10 && root.score === root.against) v += 1.25 * lifeDiff + 35 * (n.kos - root.kos);
      cache.set(k,v);
      return v;
    }

    function decide(n: Node, ply: number) {
      const moves = g.choices(n, true), replies = g.choices(n, false);
      const model = forecast(g, n, replies, better ? tactics : fit12);
      const other = both ? forecast(g, n, replies, fit12) : model;
      const base = both ? model.map((v,i) => share*v + (1-share)*other[i]!) : model.slice();
      if (!ply && still) {
        const stale = Math.min(0.85, still * 0.36);
        const focus = current && contested >= 0 ? replies.map(r => Number(r.to === contested)) : replies.map((_,i) => Number(!i));
        const count = focus.reduce<number>((a,v)=>a+v,0);
        if (count) for (let i = 0; i < base.length; i++) base[i] = (1 - stale) * base[i]! + focus[i]! * stale / count;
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
            if (still && mark(child) === now) v -= current ? Math.min(100, 12 * still) : Math.min(50, 7 * still);
          }
          if (current && contested >= 0 && a.to === contested) v -= still * 18;
          if (guard && !n.delay && n.flag >= 0 && a.to === n.flag && a.walk >= 0 &&
            !n.me.shield && !n.foe.cold && !n.foe.down) {
            if (g.rays(n.foe)[n.flag]! >= 0) v -= test.includes(kind) && kind !== 'arc' ? 40 : 17;
            else if (lateGroup.includes(kind) && kind !== 'surge' && them.path[n.foe.pos]!.moves.some(m =>
              g.next[m.to]!.includes(n.flag))) v -= kind === 'prize' && n.me.hp > 1 ? 5 : 17;
          }
          if (test.includes(kind) && kind !== 'lock') {
            if (child.me.cold && child.flag >= 0 && !child.delay && !child.foe.down &&
              them.path[child.foe.pos]!.dist[child.flag] === 1) v -= 18;
            if (kind === 'edge' && child.owner === 0 && child.flag >= 0 && us.path[child.me.pos]!.dist[child.flag]! <= 2 &&
              g.rays(child.me)[child.flag]! >= 0 && !child.me.cold) v += 5;
          }
          if (lateGroup.includes(kind) && kind !== 'catch' && !root.owner && !root.delay && root.flag >= 0) {
            const effort = Math.min(16, Math.max(0, quiet - (kind === 'dart' ? 6 : 12)));
            const d = us.path[child.me.pos]!.dist[root.flag]!;
            if (!child.owner) v -= effort * (d || 2);
            if (child.owner > 0) v += effort;
          }
          if ((kind === 'press' || improve) && root.owner < 0 && root.idle > 9 && child.owner < 0) {
            v -= Math.min(15, root.idle - 9) * Math.min(4, dist(child));
          }
          if (kind === 'range' && !near && root.flag >= 0) {
            const at = g.cells[a.to]!, target = g.cells[root.flag]!;
            v -= Math.abs(at.y - target.y);
          }
        }
        return v;
      }));
      const risk = kind === 'open' ? Math.max(0.18, 0.72 - 0.65 * Math.max(...base)) : 0.4;
      const { value: v, p } = mix(pay, base, risk, ply ? 8 : 32);
      return { value: v, p, moves, replies, model, other };
    }
    const { p, moves, replies, model, other } = decide(root,0);
    const weights = normalise(p.map(v => v < 0.02 ? 0 : v));
    let draw = random;
    let choice = moves[p.indexOf(Math.max(...p))]!;
    for (let i = 0; i < moves.length; i++) if ((draw -= weights[i]!) < 0) {
      choice = moves[i]!;
      break;
    }
    attempted = choice.to;
    if (both && kind !== 'fuse' && near) {
      seen = { turn: root.round + 1, keys: replies.map(b => record(g.resolve(root, choice, b))), base: other, advanced: model };
    }
    return actionOf(choice);
  };
}
