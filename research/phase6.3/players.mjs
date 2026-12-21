import { arena, actionOf } from '../../games/ctf/phase62/arena.ts';
import { finish } from '../../games/ctf/phase62/route.ts';
import { plans } from '../../games/ctf/phase62/tactics.ts';

// direct 只趕路，cover 願意繞柱；armed 保持同一走法，另可預射旗格、攔截及移射。
export function player(kind, id, config) {
  let g, plan, phase;
  const visits = new Map();
  return ({state:s}) => {
    g ??= arena(s.map, config, s.characters.find(c => c.id === id).team);
    plan ??= plans(g, g.us, g.them);
    const n = g.read(s), {me,foe,flag,owner} = n;
    const {us,them} = g;
    const last = s.lastFlagSpawn ? g.key(s.lastFlagSpawn) : -1;
    const stage = plan.staging(last);
    // flank 再加入提前佔位，回家途中有時間就繞往下一波可能的中路。
    if (kind === 'flank' && owner > 0) {
      const go = finish(g,n,stage,n.score===2 ? 0 : Math.max(0,9-n.idle));
      if (go) return actionOf(go);
    }
    const current = owner + '/' + flag;
    if (phase !== current) visits.clear();
    phase = current;
    visits.set(me.pos,(visits.get(me.pos) ?? 0) + 1);
    const choices = g.choices(n,true);
    const enemy = them.path[foe.pos];
    const progress = i => owner > 0 ? us.path[i].home : owner < 0 ? (kind === 'direct' ? us.path[i].dist[foe.pos] : stage[i]) :
      flag < 0 ? stage[i] : us.path[i].dist[flag] + (n.delay && flag === i ? 2 : 0);
    const danger = new Set();
    if (!foe.down && !foe.cold && !me.shield && owner >= 0) {
      for (const a of g.choices(n,false)) {
        if (a.walk >= 0 && a.shot >= 0) danger.add(g.next[a.to][a.shot]);
      }
    }
    const cost = i => {
      if (owner > 0 && !us.path[i].home) return -100;
      let v = progress(i) + (i === me.pos ? 0.65 : 0) + 0.85 * (visits.get(i) ?? 0);
      if (!foe.down && i === foe.pos) v += 4;
      if (kind === 'direct' || foe.down || owner < 0) return v;
      // 若能搶先碰旗，接受被預射的風險。雙方同時到達時先讓出一拍。
      if (flag === i && !n.delay && enemy.dist[i] > 1) return -10;
      if (kind === 'flank' && flag >= 0 && !n.delay && enemy.dist[flag] === 1 && us.path[me.pos].dist[flag] === 1) {
        if (i === flag && (foe.shots || foe.cold || me.shield)) return -10;
        if (i === me.pos && visits.get(i) === 1) return -5;
      }
      if (!owner && flag >= 0 && i !== flag && kind !== 'flank') return v;
      if (!foe.cold && !me.shield) {
        if (g.rays(foe)[i] >= 0) v += 3.5;
        if (danger.has(i)) v += 2;
      }
      // 追兵繞牆所需的步數、下一步有無出口，避免一味逃往死角。
      if (owner > 0) {
        v -= 0.65 * Math.min(6,enemy.dist[i]);
        const ahead = us.path[i].moves.filter(m => progress(m.to) < progress(i));
        if (ahead.every(m => progress(m.to) && enemy.dist[m.to] <= 2)) v += 1;
      }
      return v;
    };
    const walk = choices.filter(a => !a.drop && a.shot < 0).sort((a,b) => cost(a.to)-cost(b.to))[0];
    if (kind === 'armed' && !foe.down) {
      const target = owner < 0 ? enemy.moves.find(a => them.path[a.to].home < enemy.home)?.to :
        !n.delay && enemy.dist[flag] === 1 ? flag : foe.pos;
      const hit = choices.filter(a => a.shot >= 0 && (a.walk < 0 ? g.rays(me)[target] === a.shot :
        g.next[a.to][a.shot] === target));
      const shot = hit.find(a => a.to === walk.to) ?? hit[0];
      if (shot && (owner < 0 || target === flag || shot.to === walk.to)) return actionOf(shot);
    }
    return actionOf(walk);
  };
}
