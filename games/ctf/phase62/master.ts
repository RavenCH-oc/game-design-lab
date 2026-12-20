import { fnv1a } from '../phase4/engine.ts';
import type { Bot, CtfConfig } from '../playtest/rules.ts';
import { arena, actionOf, type Arena, type Node, type Player } from './arena.ts';
import { matrix, normalise, plans, softmax } from './tactics.ts';
import { actionFeatures, predict } from './features.ts';
import { positionFeatures } from './position.ts';
import { mixed, strong, finishValue } from './weights.ts';
import { finish } from './route.ts';

// GS 固定 121 格、生命 0–3、冷卻 2 種、重生與無敵各 0–2 回合。
// 同一層內站射只需區分初槍和後續三種餘數，雙方狀態、旗位和閒置回合可無損裝進整數。
function key(n: Node) {
  const code = (x: Player) =>
    ((((x.pos * 4 + x.hp) * 4 + (x.shots ? x.shots % 3 + 1 : 0)) * 2 + Number(x.cold)) * 3 + x.down) * 3 + x.shield;
  const flag = n.owner ? n.owner + 1 : n.flag + 4;
  return ((code(n.me) * 36000 + code(n.foe)) * 128 + flag) * 256 + n.idle;
}

// 每個動作以六成模型期望值、四成對方自由反制時的收益組成同步矩陣。
function mix(pay: number[][], q: number[], iterations: number) {
  const joint = pay.map(row => {
    const avg = row.reduce((a, x, i) => a + x * q[i]!, 0);
    return row.map(x => 0.6 * avg + 0.4 * x);
  });
  const eq = matrix(joint, iterations);
  const value = joint.reduce((s, row, i) => s + eq.p[i]! * row.reduce((v, x, j) => v + eq.q[j]! * x, 0), 0);
  return { value, p: eq.p, q: eq.q };
}

// 公開狀態足以比對移動、傷害、射擊冷卻和旗權，不猜測未命中的射向。
function observation(n: Node) {
  return [n.me.pos, n.me.hp, n.foe.pos, n.foe.hp, n.foe.shots, n.foe.cold, n.owner].join('/');
}

export function masterBot(id: string, config: CtfConfig, strategySeed = 0, experiment = ''): Bot {
  // 策略擲骰與旗點亂數分開。零是固定預設，重賽會重建下列全部記憶。
  const stream = strategySeed ? strategySeed + ':' + id : id;
  let share = 0.5;
  let seen: { turn: number; keys: string[]; base: number[]; advanced: number[] } | undefined;
  let attempted = -1;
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
    const last = root.delay ? root.flag : s.lastFlagSpawn ? g.key(s.lastFlagSpawn) : -1;
    const stage = ours.staging(last), otherStage = theirs.staging(last);
    const mark = (n: Node) => n.me.pos * g.cells.length + n.foe.pos;
    const now = mark(root);
    // 上回合有多種回應會得到同一結果（例如射偏）。累計所有吻合的機率，
    // 保留少量先驗，讓對手改變打法時權重仍可恢復。
    if (seen && seen.turn === root.round) {
      const obs = observation(root);
      const keys = seen.keys;
      const mass = (p: number[]) => p.reduce((v, t, i) => v + (keys[i] === obs ? t : 0), 0);
      const p = share * (mass(seen.advanced) + 0.02);
      const q = (1 - share) * (mass(seen.base) + 0.02);
      share = 0.04 + 0.92 * p / (p + q);
    }
    seen = undefined;
    if (!previous || previous.owner !== root.owner || !root.idle || previous.round + 1 !== root.round) {
      visits.clear();
      route.clear();
    }
    still = previous && previous.round + 1 === root.round && mark(previous) === now && previous.owner === root.owner &&
      previous.flag === root.flag && previous.me.hp === root.me.hp && previous.foe.hp === root.foe.hp ? still + 1 : 0;
    previous = root;
    // 上次想走進空格卻雙方都沒動，才能從碰撞推知同格爭搶。
    const contested = still && attempted !== root.me.pos && attempted !== root.foe.pos ? attempted : -1;
    attempted = -1;
    visits.set(now, (visits.get(now) ?? 0) + 1);
    route.set(root.me.pos, (route.get(root.me.pos) ?? 0) + 1);
    const random = fnv1a(stream + ':' + root.round + ':' + now) / 2 ** 32;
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
    const trapped = root.owner > 0 && root.idle >= 10 && visits.get(now)! >= 2;
    const life = (p: Player) => p.down ? -12 * p.down : 8 * p.hp + 3 * p.shield -
      Number(p.cold) * 5 - (p.shots ? 2 : 0);
    const estimates = [new Map<number, number>(), new Map<number, number>()];
    const solved = new Map<number, number>();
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
        // 把兩方 logit 差轉成預期得分差，保留部分血量與返家路線的直接估計。
        const xFeatures = positionFeatures(g, n, true, ours), yFeatures = positionFeatures(g, n, false, theirs);
        const z = predict(xFeatures, finishValue) - predict(yFeatures, finishValue);
        v = 0.16 * v + 84 * Math.tanh(0.5 * z);
      }
      if (late < 10 && root.score === root.against) v += 1.25 * lifeDiff + 35 * (n.kos - root.kos);
      cache.set(k, v);
      return v;
    }

    function decide(n: Node, ply: number) {
      const moves = g.choices(n, true), replies = g.choices(n, false);
      const features = actionFeatures(g, n, false, replies);
      const model = softmax(features.map(f => predict(f, strong)));
      const other = softmax(features.map(f => predict(f, mixed)));
      const base = model.map((v, i) => share * v + (1 - share) * other[i]!);
      if (!ply && still) {
        const stale = Math.min(0.85, still * 0.36);
        const focus = contested >= 0 ? replies.map(r => Number(r.to === contested)) : replies.map((_, i) => Number(i === 0));
        const count = focus.reduce((a, v) => a + v, 0);
        if (count) for (let i = 0; i < base.length; i++) base[i] = (1 - stale) * base[i]! + focus[i]! * stale / count;
      }
      if (!ply && trapped && experiment === 'readBlock') {
        const block = replies.map(r=>Number(!us.path[r.to]!.home && us.path[n.me.pos]!.moves.some(a=>a.to===r.to)));
        const total = block.reduce((sum,x)=>sum+x,0);
        if (total) for (let j=0;j<base.length;j++) base[j]=base[j]!*0.1+0.9*block[j]!/total;
      }
      // 近身先用當回合結果估計反制，再把第二回合預算分給預測與反制機率
      // 合計達 75% 的回應，最多五種。其餘仍保留在最後的完整矩陣中。
      const expand: number[] = [];
      const children = near && !ply ? moves.map(a => replies.map(b => g.resolve(n, a, b))) : undefined;
      const immediate = children?.map(row => row.map(value));
      if (immediate) {
        const { q } = mix(immediate, base, 12);
        const priority = q.map((x, i) => 0.4 * x + 0.6 * base[i]!);
        let mass = 0;
        for (const j of Array.from(priority.keys()).sort((i, j) => priority[j]! - priority[i]!)) {
          expand.push(j);
          mass += priority[j]!;
          if (mass >= 0.75 || expand.length === 5) break;
        }
      }
      const pay = moves.map((a, i) => replies.map((b, j) => {
        const child = children ? children[i]![j]! : g.resolve(n, a, b);
        let v = immediate ? immediate[i]![j]! : value(child);
        if (child.winner !== null || child.score !== n.score || child.against !== n.against) return v;
        if (expand.includes(j)) {
          const k = key(child);
          let future = solved.get(k);
          if (future === undefined) {
            future = decide(child, ply + 1).value;
            solved.set(k, future);
          }
          v = 0.25 * v + 0.75 * future;
        }
        if (!ply) {
          if (child.owner === root.owner) {
            v -= Math.min((visits.get(mark(child)) ?? 0) * 4, 36);
            if (child.owner > 0) v -= Math.min(32, 4 * (route.get(child.me.pos) ?? 0));
            if (still && mark(child) === now) v -= Math.min(100, 12 * still);
          }
          if (contested >= 0 && a.to === contested) v -= still * 18;
          if (trapped && child.owner > 0) {
            const counts=route.get(child.me.pos)??0;
            if (experiment === 'repeat') v -= Math.min(200, 25*counts);
            if (experiment === 'reset' && !counts && children?.[i]!.every(t=>t.owner>0 && t.me.pos===a.to)) v += 185;
            if (experiment === 'late' && root.idle>=16 && !counts && children?.[i]!.every(t=>t.owner>0 && t.me.pos===a.to)) v += 185;
            if (experiment === 'route' && route.get(root.me.pos)!>=6 && !counts && children?.[i]!.every(t=>t.owner>0 && t.me.pos===a.to)) v += 185;
            if (experiment === 'break' && contested>=0 && a.to===contested) v -= 145;
            if (experiment === 'exit' && !counts && contested>=0 && children?.[i]!.every(t=>t.owner>0 && t.me.pos===a.to)) v += 220;
            if (experiment === 'adjust' && !counts && children?.[i]!.every(t=>t.owner>0 && t.me.pos===a.to)) v=Math.min(150,v+120);
            if (experiment === 'sidestep' && !counts && contested>=0 && children?.[i]!.every(t=>t.owner>0 && t.me.pos===a.to)) v=Math.min(150,v+120);
          }
          if (!n.delay && n.flag >= 0 && a.to === n.flag && a.walk >= 0 &&
            !n.me.shield && !n.foe.cold && !n.foe.down && g.rays(n.foe)[n.flag]! >= 0) v -= 17;
          // 持旗過久的對手可能一直繞開射線。逐步靠近並提高實際出槍的意願。
          if (root.owner < 0 && root.idle > 9) {
            const gap = Math.min(4, dist(child));
            if (child.owner < 0) v -= Math.min(15, root.idle - 9) * gap;
            const pressure = Math.min(42, (root.idle - 10) * 3);
            if (a.shot >= 0) v += pressure * 0.8;
            if (child.owner < 0) v -= pressure * gap;
          }
        }
        return v;
      }));
      const { value: v, p } = mix(pay, base, ply ? 8 : 32);
      return { value: v, p, moves, replies, model, other };
    }
    const { p, moves, replies, model, other } = decide(root, 0);
    const weights = normalise(p.map(v => v < 0.02 ? 0 : v));
    let draw = random;
    let choice = moves[p.indexOf(Math.max(...p))]!;
    for (let i = 0; i < moves.length; i++) if ((draw -= weights[i]!) < 0) {
      choice = moves[i]!;
      break;
    }
    attempted = choice.to;
    if (near) {
      seen = { turn: root.round + 1, keys: replies.map(b => observation(g.resolve(root, choice, b))), base: other, advanced: model };
    }
    return actionOf(choice);
  };
}
