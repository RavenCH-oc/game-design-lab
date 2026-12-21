import { middleRowY } from './board.ts';
import type { GameMap, Position } from './types.ts';

/** 牆壁清單照「y 由小到大，y 相同時 x 由小到大」排列（回傳新的陣列） */
export function sortWalls(walls: Position[]): Position[] {
  return [...walls].map((wall) => ({ ...wall })).sort((a, b) => a.y - b.y || a.x - b.x);
}

/** 重生點：中間橫排 y = 高度除以 2 的整數部分；A 隊 x = 0，B 隊 x = 寬度 − 1 */
export function defaultSpawnPoints(width: number, height: number): GameMap['spawnPoints'] {
  const y = middleRowY({ height });
  return { A: { x: 0, y }, B: { x: width - 1, y } };
}

/** 所有不是牆的格子互相走得到（只算上下左右相鄰；重生點當成普通格子） */
export function allOpenCellsConnected(map: GameMap): boolean {
  const wallKeys = new Set(map.walls.map((wall) => `${wall.x},${wall.y}`));
  const open: Position[] = [];
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (!wallKeys.has(`${x},${y}`)) open.push({ x, y });
    }
  }
  if (open.length === 0) return true;
  const seen = new Set<string>([`${open[0]!.x},${open[0]!.y}`]);
  const queue: Position[] = [open[0]!];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const [dx, dy] of [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ] as const) {
      const x = current.x + dx;
      const y = current.y + dy;
      const cellKey = `${x},${y}`;
      if (x < 0 || y < 0 || x >= map.width || y >= map.height || wallKeys.has(cellKey) || seen.has(cellKey)) continue;
      seen.add(cellKey);
      queue.push({ x, y });
    }
  }
  return seen.size === open.length;
}

/** 把一張地圖整理成場面要存的樣子（複本、牆壁照順序排） */
export function normalizeMap(map: GameMap): GameMap {
  return {
    width: map.width,
    height: map.height,
    spawnPoints: { A: { ...map.spawnPoints.A }, B: { ...map.spawnPoints.B } },
    walls: sortWalls(map.walls),
  };
}
