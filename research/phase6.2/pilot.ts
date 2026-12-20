import { actionOf, arena, type Arena, type Choice, type Node, type Player } from '../../games/ctf/phase62/arena.ts';
import { fnv1a } from '../../games/ctf/phase4/engine.ts';
import type { Bot, CtfConfig } from '../../games/ctf/playtest/rules.ts';

import { normalise, softmax, matrix, plans } from '../../games/ctf/phase62/tactics.ts';

// 研究候選：同一批合法落點，分別比較追逐、預測、矩陣保障和續局。
export const pilots = ['prior', 'reply', 'guard', 'two', 'duel', 'lane', 'mix', 'bold', 'short', 'safe'] as const;
type Pilot = typeof pilots[number];

export function pilot(kind: Pilot, id: string, config: CtfConfig): Bot {
  let g: Arena, ours: ReturnType<typeof plans>, theirs: ReturnType<typeof plans>;
  const visits = new Map<number, number>();
  let lastOwner = 0;
  const mobile = !['prior', 'reply', 'guard', 'two', 'duel'].includes(kind);
  const mixed = mobile && kind !== 'lane';
  const route = new Map<number, number>();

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
    const mark = (n: Node) => n.me.pos * g.cells.length + n.foe.pos;
    const now = mark(root);
    visits.set(now, (visits.get(now) ?? 0) + 1);
    route.set(root.me.pos, (route.get(root.me.pos) ?? 0) + 1);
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
        if (safe > 75) v += mobile ? pos * 0.8 : pos * 2.1;
        if (mobile) {
          const carrier = n.owner > 0 ? us.path[x.pos]! : them.path[y.pos]!;
          v -= n.owner * 2.4 * carrier.home;
        }
      } else if (n.flag >= 0) {
        const d1 = us.path[x.pos]!.dist[n.flag]! || 2;
        const d2 = them.path[y.pos]!.dist[n.flag]! || 2;
        const diff = Math.max(d2 + y.down, n.delay + 1) - Math.max(d1 + x.down, n.delay + 1);
        v += 7 * diff + 11 * Math.max(-2, Math.min(2, diff));
        if (d1 === 1 && !n.delay && (y.cold || x.shield || d2 > 2)) v += 28;
        if (d2 === 1 && !n.delay && (x.cold || y.shield || d1 > 2)) v -= 28;
      } else v += (mobile && score ? 1 : 5) * pos;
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
        if (top && child.owner === root.owner) {
          const count = visits.get(mark(child)) ?? 0;
          v -= mobile ? Math.min(count * 7, 120) : Math.min(20, count * 3);
          if (mobile && child.owner > 0) v -= Math.min(80, 6 * (route.get(child.me.pos) ?? 0));
        }
        return v;
      }));
      const predict = softmax(enemy, 3.5);
      const robust = kind === 'guard' || kind === 'duel' || (mobile && kind !== 'bold');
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
      if (top && mixed) {
        const cycle = Math.min(6, (visits.get(now) ?? 1) - 1);
        const heat = (kind === 'safe' ? 1 : 2.4) + cycle * 1.8;
        const weights = softmax(ev, heat);
        let draw = random;
        for (let i = 0; i < moves.length; i++) if ((draw -= weights[i]!) < 0) { index = i; break; }
      }
      return { v, move: moves[index]! };
    }
    const d = us.path[root.me.pos]!.dist[root.foe.pos]!;
    const depth = (kind === 'two' || kind === 'duel' || mobile && kind !== 'short') && d <= 4 ? 2 : 1;
    return actionOf(decide(root, depth, true).move);
  };
}
