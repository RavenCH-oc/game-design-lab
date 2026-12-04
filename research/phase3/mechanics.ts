import { DIRECTIONS, isInsideBoard, isWall, samePosition, step } from './dist/core/board.ts';
import { fnv1a, nextRandom } from './dist/core/random.ts';
import type { Direction, GameMap, Position, PublicGameState } from './dist/core/types.ts';

export const throwRange = 2;
export const wallFraction = 0.25;
export const key = (p: Position) => p.x + ',' + p.y;

export function throwLanding(state: PublicGameState, from: Position, direction: Direction): Position | null {
  if (!DIRECTIONS.includes(direction)) return null;
  let at = from;
  for (let i = 0; i < throwRange; i++) {
    const p = step(at, direction);
    if (!isInsideBoard(p, state.map) || isWall(p, state.map) ||
      Object.values(state.map.spawnPoints).some(s => samePosition(s, p)) ||
      state.characters.some(c => c.position && samePosition(c.position, p))) break;
    at = p;
  }
  return at === from ? null : at;
}

export function selectWalls(map: GameMap, seed: number): Position[] {
  const groups = map.walls.filter(p => p.x <= map.width - 1 - p.x).map(p => {
    const mirror = { x: map.width - 1 - p.x, y: p.y };
    return samePosition(p, mirror) ? [p] : [p, mirror];
  });
  let rng = fnv1a('phase3-walls:' + seed);
  for (let i = groups.length - 1; i > 0; i--) {
    const { rngState, value } = nextRandom(rng);
    rng = rngState;
    const j = Math.floor(value * (i + 1));
    [groups[i], groups[j]] = [groups[j]!, groups[i]!];
  }
  const counts = new Map<number, Position[]>([[0, []]]);
  for (const group of groups) for (const [n, walls] of [...counts]) {
    if (!counts.has(n + group.length)) counts.set(n + group.length, [...walls, ...group]);
  }
  const target = map.walls.length * wallFraction;
  const chosen = [...counts.keys()].sort((a, b) => Math.abs(a - target) - Math.abs(b - target) || a - b)[0]!;
  return counts.get(chosen)!.sort((a,b) => a.y - b.y || a.x - b.x);
}
