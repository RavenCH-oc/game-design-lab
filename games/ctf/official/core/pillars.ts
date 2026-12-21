import { CTF_CONFIG } from './config.ts';
import { isValidSeed, fnv1a, nextRandom } from './random.ts';
import { allOpenCellsConnected, defaultSpawnPoints, sortWalls } from './map.ts';
import type { GameMap, Position } from './types.ts';
import { survey } from './routes.ts';

export const PILLARS = {
  size: 11,
  minWalls: 8,
  maxWalls: 12,
  spacing: 3,
  spawnClearance: CTF_CONFIG.map.spawnClearance,
  maxDraws: CTF_CONFIG.map.maxMapDraws,
} as const;

const spacing = (a: Position, b: Position): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export class PillarGenerationError extends RangeError {
  readonly seed: number;
  readonly drawsUsed: number;

  constructor(seed: number, drawsUsed: number) {
    super(`柱子地圖種子 ${seed} 重抽 ${drawsUsed} 次皆不合格`);
    this.seed = seed;
    this.drawsUsed = drawsUsed;
  }
}

export function generatePillarMap(seed: number) {
  if (!isValidSeed(seed)) throw new RangeError('地圖種子必須是 32 位元無號整數');
  const { size, minWalls, maxWalls, spawnClearance, maxDraws } = PILLARS;
  const mid = Math.floor(size / 2);
  const spawnPoints = defaultSpawnPoints(size, size);
  // 種子前綴是既有地圖序列的一部分，不隨目錄改名。
  let rngState = fnv1a(`phase4:pillars:${seed}`);
  const random = (limit: number): number => {
    const next = nextRandom(rngState);
    rngState = next.rngState;
    return Math.floor(next.value * limit);
  };
  const groups: Position[][] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x <= mid; x++) {
      const cell = { x, y };
      const mirror = { x: size - 1 - x, y };
      const group = x === mid ? [cell] : [cell, mirror];
      if (group.length === 2 && spacing(cell, mirror) < PILLARS.spacing) continue;
      if (group.some(p => Object.values(spawnPoints).some(spawn =>
        Math.max(Math.abs(p.x - spawn.x), Math.abs(p.y - spawn.y)) <= spawnClearance))) continue;
      groups.push(group);
    }
  }

  const rejected = { placement: 0, disconnected: 0, flagRoutes: 0 };
  // 每個種子的目標牆數固定。重抽只重排柱子組的順序。
  const target = minWalls + random(maxWalls - minWalls + 1);
  for (let draw = 1; draw <= maxDraws; draw++) {
    const shuffled = [...groups];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = random(i + 1);
      [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
    }
    const walls: Position[] = [];
    for (const group of shuffled) {
      if (walls.length + group.length > target) continue;
      if (group.some(p => walls.some(w => spacing(p, w) < PILLARS.spacing))) continue;
      walls.push(...group);
      if (walls.length === target) break;
    }
    if (walls.length !== target) {
      rejected.placement++;
      continue;
    }
    const map: GameMap = { width: size, height: size, walls: sortWalls(walls), spawnPoints };
    if (!allOpenCellsConnected(map)) {
      rejected.disconnected++;
      continue;
    }
    const flagRoutes = survey(map);
    if (flagRoutes.filter(route => route.allowed).length < 2) {
      rejected.flagRoutes++;
      continue;
    }
    return { map, drawsUsed: draw, rejected, flagRoutes };
  }
  throw new PillarGenerationError(seed, maxDraws);
}
