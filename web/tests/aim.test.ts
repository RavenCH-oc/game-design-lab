import { describe, expect, it } from 'vitest';
import { aimDirection, shotCells } from '../src/aim.ts';
import { describeAction } from '../src/describe.ts';
import { CTF_CONFIG, shootRangeOf, type GameMap } from '../../games/ctf/core/index.ts';

const from = { x: 5, y: 5 };
const map: GameMap = { width: 11, height: 11, spawnPoints: { A: { x: 0, y: 5 }, B: { x: 10, y: 5 } }, walls: [] };

describe('試玩棋盤瞄準', () => {
  it('GS 射擊預覽在柱子前停止', () => {
    const wall = { x: 6, y: 5 };
    const targets = shotCells(from, { ...map, walls: [wall] }, 2, 'GS');
    expect(targets).not.toContainEqual(wall);
    expect(targets).not.toContainEqual({ x: 7, y: 5 });
    expect(shotCells(from, map, 2, 'GS')).toContainEqual({ x: 7, y: 5 });
  });

  it('按房間規則解讀點擊方向，GS 可點斜線', () => {
    expect(aimDirection(from, { x: 7, y: 7 }, 'GS')).toBe('downRight');
    expect(aimDirection(from, { x: 7, y: 7 }, 'CP')).toBeNull();
    expect(aimDirection(from, { x: 7, y: 7 }, 'A')).toBeNull();
    expect(aimDirection(from, { x: 6, y: 7 }, 'GS')).toBeNull();
    expect(aimDirection(from, from, 'GS')).toBeNull();
    expect(describeAction({ type: 'shoot', direction: 'downRight' })).toBe('往右下射擊');
  });

  it('亮格使用當前射程，斜射只看實際經過的格子', () => {
    expect(shotCells(from, map, 3, 'A')).toHaveLength(12);
    expect(shotCells(from, map, 2, 'CP')).toHaveLength(8);
    expect(shotCells(from, map, 2, 'GS')).toHaveLength(12);
    const range = shootRangeOf({ stationaryShots: 1 }, { ...CTF_CONFIG, shootRange: 2 });
    expect(shotCells(from, map, range, 'GS')).toHaveLength(8);
    const ray = shotCells(from, { ...map, walls: [{ x: 6, y: 5 }, { x: 4, y: 4 }] }, 2, 'GS');
    expect(ray).toContainEqual({ x: 6, y: 6 });
    expect(ray).not.toContainEqual({ x: 4, y: 4 });
    expect(ray).not.toContainEqual({ x: 7, y: 5 });
    expect(ray).not.toContainEqual({ x: 7, y: 7 });
  });
});
