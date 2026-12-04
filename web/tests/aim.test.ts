import { describe, expect, it } from 'vitest';
import { aimDirection, shotCells, throwChoices } from '../src/aim.ts';
import { engineFor } from '../../games/ctf/playtest/engine.ts';
import { roomConfig } from '../../games/ctf/playtest/rules.ts';
import { describeAction } from '../src/describe.ts';
import { CTF_CONFIG, shootRangeOf, type GameMap } from '../../games/ctf/core/index.ts';

const from = { x: 5, y: 5 };
const map: GameMap = { width: 11, height: 11, spawnPoints: { A: { x: 0, y: 5 }, B: { x: 10, y: 5 } }, walls: [] };

describe('試玩棋盤瞄準', () => {
  it('只亮出可命中的裂牆，停止在牆格，拆除後可看到後方', () => {
    const wall = { x: 6, y: 5 };
    const walls = { ...map, walls: [wall], breakable: [wall] };
    const targets = shotCells(from, walls, 2, 'W');
    expect(targets).toContainEqual(wall);
    expect(targets).not.toContainEqual({ x: 7, y: 5 });
    expect(shotCells(from, map, 2, 'W')).toContainEqual({ x: 7, y: 5 });
  });

  it('投擲預覽只允許實際落點，兩格受阻縮為一格', () => {
    const game = engineFor('TW').createInitialState(roomConfig('TW'), 42, {
      ...map, walls: [{ x: 7, y: 5 }], breakable: [{ x: 7, y: 5 }],
    });
    game.characters[0]!.position = from;
    game.characters[1]!.position = { x: 5, y: 4 };
    const targets = throwChoices(game, from);
    expect(targets.find(t => t.direction === 'right')).toEqual({ direction: 'right', distance: 1, cell: { x: 6, y: 5 } });
    expect(targets.some(t => t.direction === 'up')).toBe(false);
  });

  it('按房間規則解讀點擊方向，只有 E+P 可點斜線', () => {
    expect(aimDirection(from, { x: 7, y: 7 }, 'EP')).toBe('downRight');
    expect(aimDirection(from, { x: 7, y: 7 }, 'CP')).toBeNull();
    expect(aimDirection(from, { x: 7, y: 7 }, 'A')).toBeNull();
    expect(aimDirection(from, { x: 6, y: 7 }, 'EP')).toBeNull();
    expect(aimDirection(from, from, 'EP')).toBeNull();
    expect(describeAction({ type: 'shoot', direction: 'downRight' })).toBe('往右下射擊');
  });

  it('亮格使用當前射程，斜射只看實際經過的格子', () => {
    expect(shotCells(from, map, 3, 'A')).toHaveLength(12);
    expect(shotCells(from, map, 2, 'CP')).toHaveLength(8);
    expect(shotCells(from, map, 2, 'EP')).toHaveLength(12);
    const range = shootRangeOf({ stationaryShots: 1 }, { ...CTF_CONFIG, shootRange: 2 });
    expect(shotCells(from, map, range, 'EP')).toHaveLength(8);
    const ray = shotCells(from, { ...map, walls: [{ x: 6, y: 5 }, { x: 4, y: 4 }] }, 2, 'EP');
    expect(ray).toContainEqual({ x: 6, y: 6 });
    expect(ray).not.toContainEqual({ x: 4, y: 4 });
    expect(ray).not.toContainEqual({ x: 7, y: 5 });
    expect(ray).not.toContainEqual({ x: 7, y: 7 });
  });
});
