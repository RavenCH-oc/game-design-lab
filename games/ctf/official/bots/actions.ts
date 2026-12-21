import type { Geometry } from './geometry.ts';
import { canShoot, DIRECTIONS, isScoringCell, samePosition, SHOT_DIRECTIONS, shootRangeOf, step,
  type Action, type Character, type Position, type PublicGameState, type CtfConfig } from '../core/index.ts';
import { isEnemySpawn, isInsideBoard, isWall } from '../core/board.ts';

export function legalActions(
  state: PublicGameState, who: Character, config: CtfConfig, geo?: Geometry,
): Action[] {
  if (!who.position || state.result) return [{ type: 'stay' }];
  const order = who.team === 'A' ? [0, 1, 2, 3] : [0, 1, 3, 2];
  // UI 單次列舉只要檢查四個鄰格。AI 已有幾何表時沿用同一份資料。
  const moves = order.filter(d => {
    if (geo) return geo.canMove(who.position!, d, who.team);
    const p = step(who.position!, DIRECTIONS[d]!);
    return isInsideBoard(p, state.map) && !isWall(p, state.map) && !isEnemySpawn(p, who.team, state.map);
  }).map(d => DIRECTIONS[d]!);
  const actions: Action[] = [{ type: 'stay' }, ...moves.map(direction => ({ type: 'move', direction }) as const)];
  if (state.flag.status === 'carried' && state.flag.carrierId === who.id) actions.push({ type: 'dropFlag' });
  if (!canShoot(state, who)) return actions;
  actions.push(...SHOT_DIRECTIONS.map(direction => ({ type: 'shoot', direction }) as const));
  if (config.moveShoot) {
    for (const moveDirection of moves) {
      for (const shootDirection of DIRECTIONS) actions.push({ type: 'moveShoot', moveDirection, shootDirection });
    }
  }
  return actions;
}

function positionChoices(who: Character, geo: Geometry): Position[] {
  if (!who.position) return [];
  return [who.position, ...DIRECTIONS.flatMap((d, i) => geo.canMove(who.position!, i, who.team)
    ? [step(who.position!, d)] : [])];
}

// 保留有機會打中的射擊。無人可能到達射線的複合動作可由同向純移動涵蓋。
export function prune(actions: Action[], state: PublicGameState, who: Character, rival: Character, geo: Geometry, config: CtfConfig) {
  const positions = rival.invulnerableRoundsLeft ? [] : positionChoices(rival, geo);
  const origin = who.position;
  return actions.filter(action => {
    if (action.type === 'moveShoot' && origin) {
      const from = step(origin, action.moveDirection);
      const to = step(from, action.shootDirection);
      const picksUp = state.flag.status === 'onGround' && samePosition(from, state.flag.position);
      return !picksUp && geo.next[geo.key(from)]![DIRECTIONS.indexOf(action.shootDirection)]! >= 0 &&
        positions.some(p => samePosition(p, to));
    }
    if (action.type === 'shoot' && origin) {
      const rays = geo.shotsFor(shootRangeOf(who, config))[geo.key(origin)]!;
      return positions.some(p => rays[geo.key(p)] === SHOT_DIRECTIONS.indexOf(action.direction));
    }
    return true;
  });
}

export function safeEscape(
  from: Position, to: Position, carrier: Character, guard: Character, state: PublicGameState,
  geo: Geometry, config: CtfConfig,
): boolean {
  if (!guard.position) return true;
  if (samePosition(to, guard.position)) return false;
  if (isScoringCell(to, carrier.team, state.map, config) || carrier.invulnerableRoundsLeft) return true;
  if (!canShoot(state, guard)) return true;
  const rays = geo.shotsFor(shootRangeOf(guard, config))[geo.key(guard.position)]!;
  if (rays[geo.key(to)]! >= 0) return false;
  if (!config.moveShoot) return true;
  return !DIRECTIONS.some((d, i) => {
    if (!geo.canMove(guard.position!, i, guard.team)) return false;
    const landing = step(guard.position!, d);
    if (samePosition(landing, from) && samePosition(to, guard.position!)) return false;
    return Math.abs(landing.x - to.x) + Math.abs(landing.y - to.y) === 1;
  });
}
