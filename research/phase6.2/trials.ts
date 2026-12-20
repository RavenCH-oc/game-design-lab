import { fnv1a } from '../../games/ctf/phase4/engine.ts';
import type { Bot, CtfConfig } from '../../games/ctf/playtest/rules.ts';
import { arena, actionOf, type Arena, type Node, type Player } from '../../games/ctf/phase62/arena.ts';
import { matrix, normalise, plans, softmax } from '../../games/ctf/phase62/tactics.ts';
import { actionFeatures, predict } from '../../games/ctf/phase62/features.ts';
import { positionFeatures } from '../../games/ctf/phase62/position.ts';
import { mixed, strong, finishValue } from '../../games/ctf/phase62/weights.ts';
import { expertPolicy, expertValue } from './expert.ts';
import { finish } from '../../games/ctf/phase62/route.ts';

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

const robust = ['critical','danger','focus','inspect','scholar','distinct','selective'];
const duels = ['claim','guarding','probe','mirror','rational','surround','lean','broad','mass','fast',...robust];
const latest = ['grip','study','field','expert','solo','readjust','listen',...duels];
export const variants = ['recall','trap','net','guess','pressing','drive','pin','stalk','contact','boldly','raid','corner','charge',...latest];
export function trial(kind: string, id: string, config: CtfConfig, strategySeed = 0): Bot {
  const policy = ['study','expert','solo','listen',...duels].includes(kind) ? expertPolicy : strong;
  const evalNet = ['field','expert','solo','listen',...duels].includes(kind) ? expertValue : finishValue;
  const learn = ['readjust','listen','scholar'].includes(kind);
  const shifts = Array.from({length:3},()=>new Float64Array(42));
  const track = ['recall','net'].includes(kind);
  const close = ['trap','net','stalk'].includes(kind);
  const trail = new Map<number, number>();
  // 策略擲骰與旗點亂數分開。零是固定預設，重賽會重建下列全部記憶。
  const stream = strategySeed ? strategySeed + ':' + id : id;
  let share = 0.5;
  let seen: { turn: number; keys: string[]; base: number[]; advanced: number[];
    features: number[][]; prior:number[]; weights:Float64Array } | undefined;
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
    const hunting = root.owner < 0 && root.idle >= 6;
    if (track && previous && previous.owner < 0 && root.owner < 0 && previous.round + 1 === root.round &&
        !previous.me.down && !previous.me.cold) trail.set(mark(previous), root.foe.pos);
    // 上回合有多種回應會得到同一結果（例如射偏）。累計所有吻合的機率，
    // 保留少量先驗，讓對手改變打法時權重仍可恢復。
    if (seen && seen.turn === root.round) {
      const obs = observation(root);
      const keys = seen.keys;
      const mass = (p: number[]) => p.reduce((v, t, i) => v + (keys[i] === obs ? t : 0), 0);
      const p = share * (mass(seen.advanced) + 0.02);
      const q = (1 - share) * (mass(seen.base) + 0.02);
      share = 0.04 + 0.92 * p / (p + q);
      if (learn) {
        // 用全部吻合公開結果的選項更新，絕不把未命中射角當作確定紀錄。
        const z = mass(seen.prior);
        if (z) for (let j = 0; j < seen.weights.length; j++) {
          let delta = 0;
          for (let i = 0; i < keys.length; i++) {
            delta += (Number(keys[i] === obs) / z - 1) * seen.prior[i]! * seen.features[i]![j]!;
          }
          seen.weights[j] = seen.weights[j]! * 0.94 + 0.15 * delta;
        }
      }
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
    if (kind === 'claim' && !root.owner && !root.delay && root.flag >= 0) {
      const take = us.path[root.me.pos]!.moves.find(m=>m.to === root.flag);
      if (take) {
        const test = {...root,me:{...root.me,pos:root.flag},foe:{...root.foe,down:root.foe.down-1}};
        if (dist(test) > 2 - root.foe.down && finish(g,test,stage,0)) return actionOf(take);
      }
    }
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
        const z = predict(xFeatures, evalNet) - predict(yFeatures, evalNet);
        v = 0.16 * v + 84 * Math.tanh(0.5 * z);
      }
      if (late < 10 && root.score === root.against) v += 1.25 * lifeDiff + 35 * (n.kos - root.kos);
      cache.set(k, v);
      return v;
    }

    function decide(n: Node, ply: number) {
      const moves = g.choices(n, true), replies = g.choices(n, false);
      const features = actionFeatures(g, n, false, replies);
      const weights = shifts[n.owner+1]!;
      const bias = learn ? features.map(row=>row.reduce((sum,f,i)=>sum+weights[i]!*f,0)) : [];
      const model = softmax(features.map((f,i) => predict(f, policy) + (bias[i] ?? 0)));
      const other = kind === 'solo' ? model : softmax(features.map((f,i) => predict(f, mixed) + (bias[i] ?? 0)));
      const base = model.map((v, i) => share * v + (1 - share) * other[i]!);
      if (track && hunting && n.owner < 0) {
        const at = trail.get(mark(n));
        const match = replies.findIndex(r => r.to === at && !r.drop);
        if (match >= 0) for (let i = 0; i < base.length; i++) base[i] = 0.27 * base[i]! + 0.73 * Number(i === match);
      }
      if (!ply && still) {
        const stale = Math.min(0.85, still * 0.36);
        const focus = contested >= 0 ? replies.map(r => Number(r.to === contested)) : replies.map((_, i) => Number(i === 0));
        const count = focus.reduce((a, v) => a + v, 0);
        if (count) for (let i = 0; i < base.length; i++) base[i] = (1 - stale) * base[i]! + focus[i]! * stale / count;
      }
      // 近身才看第二回合，對機率最高的三種回應續算。其餘保留當下估值。
      const expand = near && !ply;
      let rank:number[] = [];
      if (expand) {
        let score = base;
        if (robust.includes(kind)) {
          const instant = moves.map(a=>replies.map(b=>value(g.resolve(n,a,b))));
          const {q} = mix(instant,base,12);
          score = q.map((x,i)=>0.4*x+0.6*base[i]!);
          if (kind === 'distinct') {
            // 當下收益接近的射向，先把後續預算留給其他選擇。
            const order = score.map((_,i)=>i).sort((i,j)=>score[j]!-score[i]!);
            for (const i of order) for (const j of order) {
              if (score[j]! >= score[i]!) continue;
              if (instant.every(row=>Math.abs(row[i]!-row[j]!)<0.25)) score[j] = 0;
            }
          }
        }
        rank = score.map((_, i) => i).sort((i, j) => score[j]! - score[i]!);
        let width = kind === 'lean' || kind === 'fast' ? 2 : kind === 'broad' || kind === 'danger' ? 5 : 3;
        if (kind === 'focus') width = 2;
        if (kind === 'inspect') width = 4;
        if (kind === 'mass' || kind === 'selective') {
          let sum = 0;
          width = 0;
          while (sum < (kind === 'mass' ? 0.83 : 0.75) && width < Math.min(5,rank.length)) sum += score[rank[width++]!]!;
        }
        rank = rank.slice(0,width);
      }
      const pay = moves.map(a => replies.map((b, j) => {
        const child = g.resolve(n, a, b);
        let v = value(child);
        if (child.winner !== null || child.score !== n.score || child.against !== n.against) return v;
        if (expand && rank.includes(j)) {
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
          if (!n.delay && n.flag >= 0 && a.to === n.flag && a.walk >= 0 &&
            !n.me.shield && !n.foe.cold && !n.foe.down && g.rays(n.foe)[n.flag]! >= 0) v -= 17;
          if (root.owner < 0 && root.idle > 9 && child.owner < 0) {
            v -= Math.min(15, root.idle - 9) * Math.min(4, dist(child));
          }
          if (hunting && child.owner < 0) {
            const x = child.me, y = child.foe;
            if (close) {
              // 讓對手下一步能躲過所有射線的選項變少，含移射。
              const danger = (to: number) => !x.cold && !x.down && !y.shield && (g.rays(x)[to]! >= 0 ||
                us.path[x.pos]!.moves.some(m => g.next[m.to]!.includes(to)));
              let safe = Number(!danger(y.pos));
              for (const move of them.path[y.pos]!.moves) if (move.to !== x.pos && !danger(move.to)) safe++;
              v -= safe * Math.min(13, root.idle - 4);
            }
            if (kind === 'pressing') v -= Math.min(45, (root.idle - 4) * 3) * Math.min(4,dist(child));
            if (kind === 'guess' && a.shot >= 0) v += Math.min(48,root.idle - 4);
            if (['drive','pin','stalk','contact'].includes(kind)) {
              const speed = Math.min(42, (root.idle - 5) * 3);
              v -= speed * Math.min(4,dist(child));
              if ((kind === 'drive' || kind === 'stalk') && a.shot >= 0) v += speed * 0.78;
              if (kind === 'contact' && !x.cold && g.rays(x)[y.pos]! >= 0) v += speed;
            }
          }
          if (hunting && child.owner > 0 && (kind === 'pin' || kind === 'boldly')) v += Math.min(180, (root.idle - 5) * 12);
          if (hunting && ['raid','corner','charge',...latest].includes(kind) && child.winner === null) {
            const speed = Math.max(0, Math.min(42,(root.idle - (kind === 'raid' || latest.includes(kind) ? 10 : 6)) * 3));
            if (a.shot >= 0) v += speed * 0.8;
            if (child.owner < 0) v -= speed * Math.min(4,dist(child));
            if (child.owner > 0 && kind === 'charge') v += speed * 2;
          }
          if (!root.owner && root.flag >= 0 && !root.delay) {
            if (kind === 'guarding' && !child.owner && child.flag >= 0) {
              // 雙方都沒有旗時，控制直射、移射與進旗位置。
              const control = (x:Player, path:typeof us.path) => !x.down && !x.cold &&
                (g.rays(x)[root.flag]! >= 0 || path[x.pos]!.moves.some(m=>g.next[m.to]!.includes(root.flag)));
              v += 9 * (Number(control(child.me, us.path)) - Number(control(child.foe, them.path)));
            }
            if (kind === 'probe' && root.idle > 5 && !child.owner) {
              const gap = us.path[child.me.pos]!.dist[root.flag]! || 2;
              v -= Math.min(4,gap) * Math.min(12,root.idle - 5);
            }
            if (kind === 'surround' && !child.owner && child.me.hp && child.foe.hp && child.me.hp >= child.foe.hp) {
              v -= Math.min(4,dist(child)) * (child.me.hp > child.foe.hp ? 9 : 4);
            }
          }
        }
        return v;
      }));
      if (near && !ply && (kind === 'mirror' || kind === 'rational')) {
        // 對手面對我方可能出招時的應對。使用同一張收益矩陣，沒有未結算資訊。
        const own = kind === 'mirror' ? mix(pay,base,12).p :
          softmax(actionFeatures(g,n,true,moves).map(f=>predict(f,policy)));
        const response = softmax(replies.map((_,j)=> -pay.reduce((s,row,i)=>s+row[j]!*own[i]!,0)/12));
        for (let j=0;j<base.length;j++) base[j] = base[j]! * 0.65 + 0.35 * response[j]!;
      }
      const { value: v, p } = mix(pay, base, kind === 'fast' ? ply ? 4 : 16 : ply ? 8 : 32);
      return { value: v, p, moves, replies, model, other, base, features, weights };
    }
    const { p, moves, replies, model, other, base, features, weights: learnt } = decide(root, 0);
    const weights = normalise(p.map(v => v < 0.02 ? 0 : v));
    let draw = random;
    let choice = moves[p.indexOf(Math.max(...p))]!;
    for (let i = 0; i < moves.length; i++) if ((draw -= weights[i]!) < 0) {
      choice = moves[i]!;
      break;
    }
    attempted = choice.to;
    if (near) {
      seen = { turn: root.round + 1, keys: replies.map(b => observation(g.resolve(root, choice, b))), base: other, advanced: model,
        prior:base, features, weights:learnt };
    }
    return actionOf(choice);
  };
}
