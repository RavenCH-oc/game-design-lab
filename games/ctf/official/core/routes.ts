import type { GameMap, Position, Team } from './types.ts';

interface Edge {
  to: number;
  reverse: number;
  capacity: number;
  cost: number;
  original: number;
}

// 中線候選格必須對兩隊都有兩條不同的返家路線。保留依序走訪鄰格及解開平手的順序。
export function survey(map: GameMap) {
  const { width, height } = map;
  const size = width * height;
  const key = (p: Position) => p.y * width + p.x;
  const walls = new Set(map.walls.map(key));
  const neighbors = Array.from({ length: size }, (_, i) => {
    const x = i % width, y = Math.floor(i / width);
    const adjacent = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const;
    return adjacent.flatMap(([a, b]) =>
      a >= 0 && a < width && b >= 0 && b < height && !walls.has(b * width + a) ? [b * width + a] : []);
  });

  // 每格拆成入口與出口，中間只能走一條路。起點與已到達的得分格不受限制。
  function solve(start: number, team: Team) {
    const sink = 2 * size, source = 2 * start + 1;
    const graph: Edge[][] = Array.from({ length: sink + 1 }, () => []);
    const add = (a: number, b: number, capacity: number, cost: number) => {
      const i = graph[a]!.length, j = graph[b]!.length;
      graph[a]!.push({ to: b, reverse: j, capacity, cost, original: capacity });
      graph[b]!.push({ to: a, reverse: i, capacity: 0, cost: -cost, original: 0 });
    };
    const forbidden = key(map.spawnPoints[team === 'A' ? 'B' : 'A']);
    const goalX = map.spawnPoints[team].x;
    for (let i = 0; i < size; i++) {
      if (walls.has(i) || i === forbidden) continue;
      if (i % width === goalX) {
        add(2 * i, sink, 2, 0);
        continue;
      }
      add(2 * i, 2 * i + 1, i === start ? 2 : 1, 0);
      for (const j of neighbors[i]!) {
        if (j !== forbidden && j !== start) add(2 * i + 1, 2 * j, 1, 1);
      }
    }

    // 每條移動邊成本為一步，第二次增廣允許撤銷第一次選的邊。
    let shortest: number | null = null, flow = 0;
    for (; flow < 2; flow++) {
      const distance = Array<number>(sink + 1).fill(Infinity);
      const parent = Array<number>(sink + 1).fill(-1);
      const predecessor = new Int32Array(sink + 1);
      const queue = [source], queued = new Set(queue);
      distance[source] = 0;
      for (let h = 0; h < queue.length; h++) {
        const u = queue[h]!;
        queued.delete(u);
        graph[u]!.forEach((edge, index) => {
          const cost = distance[u]! + edge.cost;
          if (!edge.capacity || cost >= distance[edge.to]!) return;
          distance[edge.to] = cost;
          parent[edge.to] = index;
          predecessor[edge.to] = u;
          if (!queued.has(edge.to)) {
            queued.add(edge.to);
            queue.push(edge.to);
          }
        });
      }
      if (!Number.isFinite(distance[sink])) break;
      if (flow === 0) shortest = distance[sink]!;
      for (let v = sink; v !== source;) {
        const u = predecessor[v]!;
        const edge = graph[u]![parent[v]!]!;
        edge.capacity--;
        graph[v]![edge.reverse]!.capacity++;
        v = u;
      }
    }

    const paths: number[][] = [];
    for (let k = 0; k < flow; k++) {
      const path = [start];
      let u = source;
      while (u !== sink) {
        const edge = graph[u]!.find(e => e.original > e.capacity);
        if (!edge || path.length > size) throw Error('無法還原兩條路線');
        edge.capacity++;
        if (edge.cost === 1) path.push(edge.to / 2);
        u = edge.to;
      }
      paths.push(path);
    }
    return { shortest, paths: paths.sort((a, b) => a.length - b.length) };
  }

  const cells = [];
  const x = Math.floor(width / 2);
  for (let y = 0; y < height; y++) {
    const i = y * width + x;
    if (walls.has(i)) continue;
    const A = solve(i, 'A'), B = solve(i, 'B'), exits = neighbors[i]!.length;
    cells.push({ x, y, exits, A, B, allowed: exits >= 2 && A.paths.length === 2 && B.paths.length === 2 });
  }
  return cells;
}
