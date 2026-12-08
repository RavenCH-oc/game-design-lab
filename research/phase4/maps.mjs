import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import * as ep from '../../games/ctf/playtest/dist/eight/core/index.ts';
import { createGeometry } from '../../games/ctf/playtest/dist/eight/bots/codex/geometry.ts';
import { generatePillarMap, PILLARS, PillarGenerationError } from '../../games/ctf/phase4/pillars.ts';
import { survey } from '../phase2/routes.ts';
import design from './design.json' with { type: 'json' };

function measure(map, routes) {
  const geo = createGeometry(map, 2);
  const open = geo.cells.filter(p => !ep.isWall(p, map));
  const homes = Object.fromEntries(['A', 'B'].map(team => {
    const goals = open.filter(p => p.x === map.spawnPoints[team].x);
    const distances = open.map(p => [p, Math.min(...goals.map(g => geo.distance(p, g, team)))]);
    const counts = new Map();
    for (const [p, d] of distances.sort(([, a], [, b]) => a - b)) {
      const count = d === 0 ? 1 : geo.next[geo.key(p)].reduce((sum, key, i) => {
        if (!geo.canMove(p, i, team)) return sum;
        const q = geo.cells[key];
        return goals.some(g => geo.distance(q, g, team) === d - 1) ? sum + (counts.get(key) ?? 0) : sum;
      }, 0);
      counts.set(geo.key(p), count);
    }
    return [team, counts];
  }));
  return {
    walls: map.walls.length,
    density: map.walls.length / (map.width * map.height),
    narrow: open.filter(p => geo.next[geo.key(p)].filter(q => q >= 0).length <= 2).length,
    shotPairs: open.reduce((sum, p) => sum + geo.shots[geo.key(p)].filter(d => d >= 0).length, 0),
    shotPairsPerCell: open.reduce((sum, p) => sum + geo.shots[geo.key(p)].filter(d => d >= 0).length, 0) / open.length,
    flags: routes.filter(r => r.allowed).map(r => ({
      position: { x: r.x, y: r.y }, exits: r.exits,
      routes: Object.fromEntries(['A', 'B'].map(team => [team, {
        shortest: r[team].shortest, shortestCount: homes[team].get(geo.key(r)),
        alternativeGap: r[team].paths[1].length - 1 - r[team].shortest,
        disjointPaths: r[team].paths.map(path => path.map(i => geo.cells[i])),
      }])),
    })),
  };
}

const audit = design.generationAudit;
const rows = [];
for (let seed = audit.first; seed < audit.first + audit.count; seed++) {
  try {
    const out = generatePillarMap(seed);
    const map = out.map;
    assert.deepEqual(generatePillarMap(seed), out);
    assert(ep.allOpenCellsConnected(map));
    assert(map.walls.length >= 8 && map.walls.length <= 12);
    for (const [i, p] of map.walls.entries()) {
      assert(map.walls.some(w => w.x === map.width - 1 - p.x && w.y === p.y));
      assert(map.walls.slice(i + 1).every(q => Math.abs(q.x - p.x) + Math.abs(q.y - p.y) >= PILLARS.spacing));
      assert(Object.values(map.spawnPoints).every(q => Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) > PILLARS.spawnClearance));
    }
    const result = measure(map, out.flagRoutes);
    assert(result.flags.length >= 2);
    rows.push({ seed, variant: 'G', draws: out.drawsUsed, rejected: out.rejected, ...result });
  } catch (error) {
    if (!(error instanceof PillarGenerationError)) throw error;
    rows.push({ seed, variant: 'G', error: error.message, draws: error.drawsUsed });
  }
  const map = ep.generateMap(seed, 11, 11, ep.CTF_CONFIG.map);
  rows.push({ seed, variant: 'EP', draws: map.drawsUsed, ...measure(map.map, survey(map.map)) });
}
mkdirSync(new URL('./raw/', import.meta.url), { recursive: true });
writeFileSync(new URL('./raw/maps.jsonl.gz', import.meta.url), gzipSync(rows.map(r => JSON.stringify(r)).join('\n') + '\n'));
console.log(rows.length, '張地圖，柱子生成失敗', rows.filter(r => r.error).length);
