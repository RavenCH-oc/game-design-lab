import { fnv1a } from '../phase4/engine.ts';
import type { Bot, CtfConfig } from '../playtest/rules.ts';
import { arena, actionOf, type Arena, type Choice, type Player, type Node } from './arena.ts';
import { normalise, softmax, matrix, plans } from './tactics.ts';
import { finish } from './route.ts';
import { forecast, predict } from './features.ts';
import { positionFeatures } from './position.ts';
import { fit4, fit12, goal12 } from './weights.ts';

const scored = ['point', 'worth', 'blend', 'profit', 'secure'];
const learned = ['learn', 'crux', 'mini', 'small', 'keen', 'sharp', ...scored];
export const trials = ['steady', 'adapt', 'hedge', 'read', 'light', 'line', 'orbit', 'cut', 'cool', 'rush', ...learned] as const;
type Trial = typeof trials[number];

// 從兩次公開狀態之間的差異取得證據。撞牆、未命中等有歧義時，把所有相符候選的機率相加。
function observation(n: Node) {
  return [n.me.pos, n.me.hp, n.foe.pos, n.foe.hp, n.foe.shots, n.foe.cold, n.owner].join('/');
}

function prior(g: Arena, n: Node, own: boolean, choices: Choice[], attack: boolean) {
  const x = own ? n.me : n.foe, y = own ? n.foe : n.me;
  const a = own ? g.us : g.them, b = own ? g.them : g.us;
  const owner = own ? n.owner : -n.owner;
  const p = a.path[x.pos]!, q = b.path[y.pos]!;
  const before = n.flag >= 0 ? p.dist[n.flag]! : 0;
  const theirs = n.flag >= 0 ? q.dist[n.flag]! : 0;
  const ray = g.rays(x);
  return normalise(choices.map(c => {
    if (c.drop) return 0.01;
    const dest = a.path[c.to]!;
    const forward = n.flag >= 0 && dest.dist[n.flag]! < before;
    if (owner > 0) return dest.home < p.home ? (attack ? 80 : 12) : c.walk < 0 ? 2 : 1;
    if (c.shot >= 0) {
      const aim = (at: number) => c.walk < 0 ? ray[at] === c.shot : g.next[c.to]![c.shot] === at;
      const scale = c.walk < 0 ? 1 : forward ? 0.7 : 0.3;
      if (!n.delay && theirs === 1 && aim(n.flag)) return (attack ? 100 : 18) * scale;
      if (owner < 0 && q.moves.some(m => b.path[m.to]!.home < q.home && aim(m.to))) return (attack ? 60 : 18) * scale;
      return scale * (aim(y.pos) ? 6 : 1.5);
    }
    if (n.flag >= 0 && !n.delay && before === 1 && c.to === n.flag) return attack ? 3 : 23;
    return forward ? 6 : c.walk < 0 ? 0.4 : 1;
  }));
}

function adapt() {
  const base = [0.23, 0.42, 0.25, 0.10];
  const weights = [base, base, base];
  let record: { round: number; role: number; models: number[][]; outcomes: string[] } | undefined;
  function update(n: Node) {
    const old = record;
    record = undefined;
    if (!old || n.round !== old.round + 1) return;
    const key = observation(n);
    const same = old.outcomes.map(k => Number(k === key));
    const w = weights[old.role]!;
    const post = normalise(old.models.map((m, i) => w[i]! * (0.04 + m.reduce((s, v, j) => s + v * same[j]!, 0))));
    weights[old.role] = post.map((p, i) => 0.80 * p + 0.20 * base[i]!);
  }
  function remember(n: Node, models: number[][], outcomes: Node[]) {
    record = { round: n.round, role: n.owner + 1, models, outcomes: outcomes.map(observation) };
  }
  return { update, remember, weights };
}

export function search(kind: Trial, id: string, config: CtfConfig): Bot {
  let g: Arena, ours: ReturnType<typeof plans>, theirs: ReturnType<typeof plans>;
  const visits = new Map<number, number>();
  const route = new Map<number, number>();
  const memory = adapt();
  const train = learned.includes(kind);
  const net = scored.includes(kind);
  const running = train || ['line', 'orbit', 'cut', 'cool', 'rush'].includes(kind);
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
    if (lastOwner !== root.owner || !root.idle) {
      visits.clear();
      route.clear();
    }
    lastOwner = root.owner;
    if (kind !== 'steady' && !running) memory.update(root);
    const mark = (n: Node) => n.me.pos * g.cells.length + n.foe.pos;
    const now = mark(root);
    const repeats = visits.get(now) ?? 0;
    visits.set(now, repeats + 1);
    route.set(root.me.pos, (route.get(root.me.pos) ?? 0) + 1);
    const random = fnv1a(id + ':' + s.round + ':' + now) / 2 ** 32;
    const late = config.regularMaxRounds - root.round;
    if (running && root.owner === 1) {
      const go = finish(g, root, stage, root.score >= 2 || late < 20 || kind === 'rush' ? 0 : Math.max(0, 9 - root.idle));
      if (go) return actionOf(go);
    }
    const life = (p: Player) => p.down ? -12 * p.down : 8 * p.hp + 3 * p.shield -
      Number(p.cold) * 5 - (p.shots ? 2 : 0);

    const cache = new Map<string, number>();
    function value(n: Node) {
      if (n.winner !== null) return n.winner * 220;
      const x = n.me, y = n.foe;
      const score = n.score - root.score - n.against + root.against;
      const pos = otherStage[y.pos]! - stage[x.pos]!;
      let v = score * 130 + (life(x) - life(y)) * (late <= 0 ? 2 : 1);
      if (n.owner) {
        const safe = n.owner > 0 ? ours.escape(x, y) : theirs.escape(y, x);
        const carrier = n.owner > 0 ? us.path[x.pos]! : them.path[y.pos]!;
        v += n.owner * (safe - 2.4 * carrier.home);
        if (safe > 75) v += pos * 1.3;
      } else if (n.flag >= 0) {
        const d1 = us.path[x.pos]!.dist[n.flag]! || 2;
        const d2 = them.path[y.pos]!.dist[n.flag]! || 2;
        const diff = Math.max(d2 + y.down, n.delay + 1) - Math.max(d1 + x.down, n.delay + 1);
        v += 7 * diff + 11 * Math.max(-2, Math.min(2, diff));
        if (d1 === 1 && !n.delay && (y.cold || x.shield || d2 > 2)) v += 28;
        if (d2 === 1 && !n.delay && (x.cold || y.shield || d1 > 2)) v -= 28;
      } else v += (score ? 1.3 : 5) * pos;
      if (!net || !near || !n.owner && n.flag < 0) return v;
      const key = [n.me.pos,n.foe.pos,n.me.hp,n.foe.hp,n.me.shots,n.foe.shots,+n.me.cold,+n.foe.cold,n.owner,n.flag,n.idle,n.round].join('.');
      const found = cache.get(key);
      if (found !== undefined) return found;
      const z = predict(positionFeatures(g,n,true,ours), goal12) - predict(positionFeatures(g,n,false,theirs), goal12);
      const scale = kind === 'blend' ? 0.42 : 0.84;
      const result = (1 - scale) * v + scale * 100 * Math.tanh(0.5 * z);
      cache.set(key, result);
      return result;
    }

    function decide(n: Node, depth: number, top: boolean) {
      const moves = g.choices(n, true), replies = g.choices(n, false);
      const p = prior(g, n, true, moves, false);
      const enemy = replies.map(() => 0);
      const pay = moves.map((a, i) => replies.map((b, j) => {
        const child = g.resolve(n, a, b);
        const estimate = value(child);
        enemy[j]! -= estimate * p[i]!;
        let v = estimate;
        if (depth > 1 && child.winner === null && child.score === n.score && child.against === n.against) {
          v = 0.25 * estimate + 0.75 * decide(child, depth - 1, false).v;
        }
        if (top && child.owner === root.owner && child.winner === null) {
          const count = visits.get(mark(child)) ?? 0;
          v -= Math.min(count * 4, 36);
          if (child.owner > 0) v -= Math.min(32, 4 * (route.get(child.me.pos) ?? 0));
        }
        if (running && (!train || kind === 'sharp' || kind === 'profit') && top && !child.winner && !n.delay && n.flag >= 0 && a.to === n.flag && a.walk >= 0) {
          if (!n.me.shield && !n.foe.cold && !n.foe.down && g.rays(n.foe)[n.flag]! >= 0 &&
            kind !== 'line' && kind !== 'rush') v -= kind === 'cool' ? 45 : 22;
        }
        return v;
      }));
      const passive = normalise(replies.map(c => c.shot < 0 && c.walk < 0 && !c.drop ? 30 : 0.3));
      const models = [prior(g, n, false, replies, false), softmax(enemy, 3.5), prior(g, n, false, replies, true), passive];
      const w = memory.weights[n.owner + 1]!;
      const base = train ? forecast(g, n, replies, kind === 'small' ? fit4 : fit12) :
        replies.map((_, i) => models.reduce((s, m, j) => s + m[i]! * w[j]!, 0));
      const expected = pay.map(row => row.reduce((v, r, i) => v + base[i]! * r, 0));
      const robust = kind === 'hedge' || kind === 'light' || kind === 'cut' || kind === 'crux' || kind === 'secure';
      const risk = train ? robust ? 0.4 : kind === 'keen' ? 0 : 0.18 : kind === 'read' ? 0.15 : 0.5;
      const eq = matrix(robust ? pay.map((row, i) => row.map(v => risk * v + (1 - risk) * expected[i]!)) : pay, top ? 32 : 8);
      const ev = pay.map((row, i) => (1 - risk) * expected[i]! + risk * row.reduce((v, r, j) => v + eq.q[j]! * r, 0));
      let index = ev.indexOf(Math.max(...ev));
      const v = robust ? ev.reduce((t, val, i) => t + eq.p[i]! * val, 0) : ev[index]!;
      if (top && near) {
        const weights = robust ? normalise(eq.p.map(p => p < 0.02 ? 0 : p)) : softmax(ev, 0.7 + Math.min(repeats, 4) * 0.65);
        let draw = random;
        for (let i = 0; i < moves.length; i++) if ((draw -= weights[i]!) < 0) { index = i; break; }
        memory.remember(n, models, replies.map(b => g.resolve(n, moves[index]!, b)));
      }
      return { v, move: moves[index]! };
    }
    const near = !root.foe.down && us.path[root.me.pos]!.dist[root.foe.pos]! <= 4;
    return actionOf(decide(root, (kind !== 'light' && kind !== 'mini' && kind !== 'point' && near) ? 2 : 1, true).move);
  };
}
