import { DIRECTIONS, isInsideBoard, isWall, samePosition, type Position } from '../../games/ctf/core/index.ts';
import { rangeInDirection, shotDirections, shotStep, throwLanding, type GameMap, type PublicGameState,
  type RulesId, type ShotDirection } from '../../games/ctf/playtest/rules.ts';

export function throwChoices(game: PublicGameState, from: Position) {
  return DIRECTIONS.flatMap(direction => {
    const cell = throwLanding(game, from, direction);
    if (!cell) return [];
    const distance = Math.abs(cell.x - from.x) + Math.abs(cell.y - from.y);
    return [{ direction, cell, distance }];
  });
}

export function aimDirection(from: Position, to: Position, rules: RulesId): ShotDirection | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if ((!dx && !dy) || (dx && dy && Math.abs(dx) !== Math.abs(dy))) return null;
  return shotDirections(rules).find((direction) => {
    const p = shotStep(from, direction);
    return p.x - from.x === Math.sign(dx) && p.y - from.y === Math.sign(dy);
  }) ?? null;
}

/** 預覽純地形射線，角色會移動後才由核心判定命中。 */
export function shotCells(from: Position, map: GameMap, range: number, rules: RulesId): Position[] {
  return shotDirections(rules).flatMap((direction) => {
    const cells: Position[] = [];
    let cell = from;
    for (let i = 0; i < rangeInDirection(direction, range); i++) {
      cell = shotStep(cell, direction);
      if (!isInsideBoard(cell, map)) break;
      if (isWall(cell, map)) {
        if (map.breakable?.some(p => samePosition(p, cell))) cells.push(cell);
        break;
      }
      cells.push(cell);
    }
    return cells;
  });
}
