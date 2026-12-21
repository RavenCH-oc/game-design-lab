import { createGeometry, type Geometry } from './geometry.ts';
import { legalActions } from './actions.ts';
import { step, scoringCells, samePosition, shootRangeOf, SHOT_DIRECTIONS, fnv1a,
  type Character, type Position, type Action, type Bot, type CtfConfig } from '../core/index.ts';

// 簡單、普通、困難共用的基礎選路。保留同分時的候選順序與雜湊輸入。
export function planRoute(runOnly: boolean, id: string, config: CtfConfig): Bot {
  let geo: Geometry;
  let previous = '', lastPair = '', repeats = 0;
  let avoid = '', until = 0;
  return ({ state: s }) => {
    const me = s.characters.find(c => c.id === id)!, foe = s.characters.find(c => c.id !== id)!;
    if (!me.position || s.result) return { type: 'stay' };
    geo ??= createGeometry(s.map, config.shootRange);
    const from = me.position, enemy = foe.position ?? s.map.spawnPoints[foe.team];
    const mine = s.flag.status === 'carried' && s.flag.carrierId === id;
    const theirs = s.flag.status === 'carried' && s.flag.carrierId === foe.id;
    const ground = (p: Position) => s.flag.status === 'onGround' && samePosition(s.flag.position, p);
    const actions = legalActions(s, me, config, geo);
    const hash = fnv1a(JSON.stringify([id, s.round, from, enemy]));
    const dist = (p: Position, q: Position, c = me) => geo.distance(p, q, c.team);
    const homes = (c: Character) => scoringCells(c.team, s.map, config);
    const home = (p: Position, c: Character) => Math.min(...homes(c).map(g => dist(p, g, c)));
    const pair = JSON.stringify([from, enemy]);
    repeats = pair === lastPair ? repeats + 1 : 0;
    lastPair = pair;

    // 先選返家、接旗、攔截或佔位的目的地。兩人反覆卡在一起時暫時避開原爭奪點。
    const lead = s.scores[me.team] - s.scores[foe.team];
    const urgent = s.scores[foe.team] >= 2 || s.phase === 'overtime' || s.round >= 195;
    const options: { name: string; p: Position; cost: number }[] = [];
    const add = (name: string, p: Position, cost: number) =>
      options.push({ name, p, cost: cost + (previous && previous !== name ? 1.25 : 0) });
    const eta = home(enemy, foe);
    if (mine) {
      for (const p of homes(me)) add('home', p, dist(from, p));
    } else {
      const f = s.flag;
      if (f.status === 'announced' || f.status === 'onGround') {
        const p = f.status === 'onGround' ? f.position : f.nextPosition;
        const d = dist(from, p) || 2, other = dist(enemy, p, foe) + foe.respawnCountdown;
        const delay = f.status === 'announced' ? f.roundsLeft + 1 : 0;
        const arrival = Math.max(d, delay) + home(p, me);
        const contested = other <= d + 1 && other <= 3;
        if (contested && previous === 'flag' && repeats >= 2) {
          avoid = 'flag';
          until = s.round + 7;
        }
        const pressure = avoid === 'flag' && s.round < until ? 15 :
          contested ? (me.hp <= 1 ? 4 : 1) + Math.min(12, repeats * 4) : 0;
        add('flag', p, arrival + pressure);
      }
      if (theirs && !runOnly) {
        for (const p of geo.cells) {
          const t = dist(enemy, p, foe);
          if (t + home(p, foe) !== eta || t >= eta) continue;
          const d = dist(from, p);
          if (d > t + 2 || d > eta + 1) continue;
          add('intercept', p, d + 2 + (lead > 0 && !urgent ? 6 : 0) - (urgent || lead < 0 ? 6 : 0));
        }
      }
      if (!options.length) {
        for (const p of s.map.safeFlagCells!) add('stage', p, dist(from, p) + Math.abs(p.y - 5));
      }
    }
    const goal = options.sort((a, b) => a.cost - b.cost)[0]!;
    previous = goal.name;

    // 對手仍可選擇停留或側移。預測只用可能的落點，不取得尚未結算的動作。
    const landing = (a: Action, p: Position) => a.type === 'move' ? step(p, a.direction) :
      a.type === 'moveShoot' ? step(p, a.moveDirection) : p;
    const hits = (a: Action, c: Character, p: Position) => {
      if (!c.position) return false;
      if (a.type === 'moveShoot') {
        const q = landing(a, c.position);
        return !ground(q) && samePosition(step(q, a.shootDirection), p);
      }
      return a.type === 'shoot' &&
        geo.shotsFor(shootRangeOf(c, config))[geo.key(c.position)]![geo.key(p)] === SHOT_DIRECTIONS.indexOf(a.direction);
    };
    const replies = legalActions(s, foe, config, geo);
    const moves = replies.filter(a => a.type === 'move' || a.type === 'stay');
    const choices = moves.map(a => landing(a, enemy));
    const weights = choices.map(p => theirs && home(p, foe) < eta ? 5 :
      ground(p) && !samePosition(p, enemy) ? 3 + Math.min(2, repeats) : 1);
    let best = -Infinity, chosen: Action = { type: 'stay' };
    for (const a of actions) {
      if (a.type === 'dropFlag' || runOnly && (a.type === 'shoot' || a.type === 'moveShoot')) continue;
      const p = landing(a, from);
      const moved = p !== from;
      const pickup = moved && !mine && ground(p);
      const scoring = (mine || pickup) && home(p, me) === 0;
      let value = -3 * (mine ? home(p, me) : dist(p, goal.p));
      if (pickup) value += 10;
      if (scoring) value += 100;
      if (moved && foe.position && samePosition(p, enemy)) value -= 6;
      if (moved && foe.position && choices.some(q => samePosition(q, p))) value -= 1 + Math.min(4, repeats);
      if (!scoring && !me.invulnerableRoundsLeft && replies.some(r => hits(r, foe, p))) {
        value -= mine || me.hp === 1 ? 4 : 1.4;
      }
      if (a.type === 'shoot' || a.type === 'moveShoot') {
        let benefit = 0;
        if (foe.position && !foe.invulnerableRoundsLeft) choices.forEach((q, i) => {
          if (hits(a, me, q) && !(theirs && home(q, foe) === 0)) benefit += weights[i]!;
        });
        if (avoid && s.round < until && goal.name !== avoid && !theirs && !mine && dist(p, goal.p) >= dist(from, goal.p)) continue;
        value += benefit * (theirs ? 6 : 2.5) - (a.type === 'moveShoot' ? 1.6 : 0.6);
        if (!benefit) continue;
      }
      if (!moved && a.type === 'stay') value -= repeats ? 3 : 0.2;
      if (goal.name === 'flag' && samePosition(p, goal.p) && !pickup) value -= 5;
      value += fnv1a(hash + JSON.stringify(a)) / 2 ** 32 * 0.15;
      if (value > best) {
        best = value;
        chosen = a;
      }
    }
    return chosen;
  };
}
