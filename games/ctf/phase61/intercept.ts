import type { Geometry } from '../playtest/dist/eight/bots/codex/geometry.ts';
import { legalActions } from '../phase4/bots.ts';
import { scoringCells, samePosition, shootRangeOf, SHOT_DIRECTIONS, step,
  type Action, type Character, type CtfConfig, type Position, type PublicGameState } from '../phase4/engine.ts';

// 普通只看對方下一步和接著可能通過的路口，不推演雙方交換後的旗權。
export function intercept(s: PublicGameState, me: Character, foe: Character, geo: Geometry, config: CtfConfig) {
  const from = me.position!, enemy = foe.position!;
  const cells = scoringCells(foe.team, s.map, config);
  const home = (p: Position) => Math.min(...cells.map(q => geo.distance(p, q, foe.team)));
  const exits = (p: Position) => geo.next[geo.key(p)]!.flatMap((k, i) =>
    geo.canMove(p, i, foe.team) && home(geo.cells[k]!) < home(p) ? [geo.cells[k]!] : []);
  const flag = s.flag.status === 'onGround' ? s.flag.position : null;
  const remaining = home(enemy);
  const options = flag ? [flag] : [enemy, ...geo.next[geo.key(enemy)]!.flatMap((k, i) =>
    geo.canMove(enemy, i, foe.team) ? [geo.cells[k]!] : [])];
  const targets = options.map(p => ({ p, lead: exits(p), weight: !flag && home(p) < remaining ? 5 : 1 }));
  const rays = geo.shotsFor(shootRangeOf(me, config))[geo.key(from)]!;
  let best = -Infinity;
  let choice: Action | undefined;
  for (const a of legalActions(s, me, config, geo)) {
    const q = a.type === 'move' ? step(from, a.direction) : a.type === 'moveShoot' ? step(from, a.moveDirection) : from;
    if (flag && a.type === 'moveShoot' && samePosition(q, flag)) continue;
    let value = 0;
    for (const { p, lead, weight } of targets) {
      const blocked = samePosition(q, p) || samePosition(q, enemy) && samePosition(p, from);
      const at = blocked ? from : q;
      const target = blocked ? enemy : p;
      const hit = !foe.invulnerableRoundsLeft && (a.type === 'shoot' ?
        rays[geo.key(target)] === SHOT_DIRECTIONS.indexOf(a.direction) :
        a.type === 'moveShoot' && !blocked && samePosition(step(q, a.shootDirection), p));
      const gap = (t: Position) => Math.min(12, geo.distance(at, t, me.team));
      const cut = lead.length ? Math.min(...lead.map(gap)) : gap(target);
      // 進得分排先計分。這一步只有擋下移動才來得及。
      value += weight * (hit && home(target) ? 14 : blocked && !home(p) ? 10 : -gap(target) - 1.4 * cut);
    }
    if (a.type === 'moveShoot') value -= 3;
    if (a.type === 'shoot') value -= 1;
    if (value > best) { best = value; choice = a; }
  }
  return choice;
}
