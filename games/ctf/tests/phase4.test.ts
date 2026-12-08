import { describe, expect, it } from 'vitest';
import * as ep from '../playtest/dist/eight/core/index.ts';
import {
  createPhase4State, getCharacterView, phase4Config, resolveRound, type Action, type GameState,
} from '../phase4/engine.ts';
import { generatePillarMap, PILLARS } from '../phase4/pillars.ts';
import { createPhase4Bot } from '../phase4/bots.ts';
import { compound, move, shoot, stay, tactics } from '../phase4/tactics.ts';

const cases = tactics();
const config = phase4Config('M');
const run = (state: GameState, A1: Action, B1: Action = stay) => resolveRound(state, { A1, B1 }, config);
const open = (index: number) => structuredClone(cases[index]!.state);
const hp = (state: GameState) => state.characters.map(c => c.hp);

describe('Phase 4 柱子與相容性', () => {
  it('保留 E+P 與 M 的初始地形、旗點和未使用複合動作時的結算', () => {
    const seed = 641001;
    let old = ep.createInitialState({ ...ep.CTF_CONFIG, shootRange: 2 }, seed);
    let current = createPhase4State('M', seed);
    for (let round = 0; round < 24; round++) {
      const { characters, ...rest } = current;
      expect({ ...rest, characters: characters.map(({ moveShootCooling: _, ...c }) => c) }).toEqual(old);
      const A1 = round % 3 === 0 ? shoot('right') : move('right');
      const B1 = round % 3 === 0 ? shoot('left') : move('left');
      const a = ep.resolveRound(old, { A1, B1 }, config);
      const b = run(current, A1, B1);
      expect(b.events).toEqual(a.events);
      old = a.state;
      current = b.state;
    }
  });

  it('32 張柱子圖符合淨空、全圖連通、鏡像、距離及 P，G 和 GM 共用地圖', () => {
    for (let seed = 641001; seed < 641033; seed++) {
      const { map, flagRoutes } = generatePillarMap(seed);
      expect(ep.allOpenCellsConnected(map)).toBe(true);
      expect(map.walls.length).toBeGreaterThanOrEqual(8);
      expect(map.walls.length).toBeLessThanOrEqual(12);
      expect(flagRoutes.filter(r => r.allowed).length).toBeGreaterThanOrEqual(2);
      for (const [i, a] of map.walls.entries()) {
        expect(map.walls).toContainEqual({ x: 10 - a.x, y: a.y });
        for (const b of map.walls.slice(i + 1)) expect(Math.abs(a.x - b.x) + Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(3);
        for (const s of Object.values(map.spawnPoints)) expect(Math.max(Math.abs(a.x - s.x), Math.abs(a.y - s.y))).toBeGreaterThan(PILLARS.spawnClearance);
      }
      expect(createPhase4State('G', seed).map).toEqual(createPhase4State('GM', seed).map);
    }
  });
});

describe('Phase 4 固定局面', () => {
  it('追擊者可配合走位預射，持旗者可閃避', () => {
    const state = open(0);
    const chase = run(state, compound('right', 'down'));
    expect(chase.events).toContainEqual(expect.objectContaining({ type: 'shot', moveShoot: true, range: 1, from: { x: 6, y: 4 }, hitId: 'B1' }));
    expect(chase.state.flag.status).toBe('onGround');
    const dodge = run(state, compound('right', 'down'), move('right'));
    expect(dodge.state.flag).toEqual(state.flag);
    expect(dodge.state.characters[0]!.moveShootCooling).toBe(true);
  });

  it('兩格直射、斜射與純移動各有用途', () => {
    expect(hp(run(open(2), shoot('right')).state)).toEqual([3, 2]);
    expect(hp(run(open(2), compound('right', 'right')).state)).toEqual([3, 3]);
    expect(hp(run(open(3), shoot('downRight')).state)).toEqual([3, 2]);
    expect(hp(run(open(3), compound('right', 'down')).state)).toEqual([3, 2]);
    // 斜射能在命中後保留下一回合開槍能力。
    expect(run(open(3), shoot('downRight')).state.characters[0]!.moveShootCooling).toBe(false);
    expect(run(open(4), move('right')).state.characters[0]!.moveShootCooling).toBe(false);
    expect(run(open(4), compound('right', 'right')).state.characters[0]!.moveShootCooling).toBe(true);
  });

  it('空槍也冷卻一回合，對手可在冷卻時免費還擊', () => {
    const first = run(open(5), compound('right', 'up'));
    expect(getCharacterView(first.state, 'B1').state.characters[0]!.moveShootCooling).toBe(true);
    const second = run(first.state, shoot('right'), shoot('left'));
    expect(second.events).toContainEqual(expect.objectContaining({ type: 'invalidAction', characterId: 'A1' }));
    expect(hp(second.state)).toEqual([2, 3]);
    expect(second.state.characters[0]!.moveShootCooling).toBe(false);
    const moving = run(first.state, move('up'));
    expect(moving.state.characters[0]!.position).toEqual({ x: 5, y: 3 });
    expect(run(first.state, compound('up', 'right')).events).toContainEqual(expect.objectContaining({ type: 'invalidAction' }));
  });

  it('同步複合射擊即使雙殺也都發射，對普通射擊亦相同', () => {
    const state = open(6);
    for (const c of state.characters) c.hp = 1;
    for (const characters of [state.characters, [...state.characters].reverse()]) {
      const result = run({ ...state, characters }, compound('down', 'right'), compound('up', 'left'));
      expect(result.state.knockdowns).toEqual({ A: 1, B: 1 });
      expect(result.events.filter(e => e.type === 'shot')).toHaveLength(2);
    }
    const mixed = open(13);
    for (const c of mixed.characters) c.hp = 1;
    expect(run(mixed, compound('right', 'right'), shoot('left')).state.knockdowns).toEqual({ A: 1, B: 1 });
  });

  it('同格、交換、占位、越界與牆將整次複合射擊取消', () => {
    const same = run(open(7), compound('right', 'right'), compound('left', 'left'));
    const adjacent = open(7);
    adjacent.characters[1]!.position = { x: 5, y: 4 };
    const swap = run(adjacent, compound('right', 'right'), compound('left', 'left'));
    const occupied = run(adjacent, compound('right', 'right'));
    const wall = open(7);
    wall.map.walls.push({ x: 5, y: 4 });
    const edge = open(7);
    edge.characters[0]!.position = { x: 0, y: 4 };
    for (const [out, reason] of [[same, 'sameTarget'], [swap, 'swap'], [occupied, 'occupied'],
      [run(wall, compound('right', 'right')), 'wall'], [run(edge, compound('left', 'right')), 'outOfBounds']] as const) {
      expect(out.events).toContainEqual(expect.objectContaining({ type: 'moveBlocked', reason }));
      expect(out.events.some(e => e.type === 'shot')).toBe(false);
      expect(out.state.characters.every(c => !c.moveShootCooling)).toBe(true);
    }
  });

  it('成功拿旗與同回合撿旗得分都取消射擊，持旗時直接拒絕', () => {
    const result = run(open(8), compound('right', 'right'));
    expect(result.state.flag).toEqual({ status: 'carried', carrierId: 'A1' });
    expect(result.state.characters[0]!.moveShootCooling).toBe(false);
    const scoring = open(8);
    scoring.characters[0]!.position = { x: 1, y: 4 };
    scoring.flag = { status: 'onGround', position: { x: 0, y: 4 } };
    const score = run(scoring, compound('left', 'right'));
    expect(score.state.scores.A).toBe(1);
    expect(score.events.some(e => e.type === 'shot')).toBe(false);
    expect(run(open(9), compound('right', 'right')).events).toContainEqual(expect.objectContaining({ type: 'invalidAction' }));
  });

  it('過熱、連射重置、無敵、重生及公開資料沿用結算順序', () => {
    const state = open(10);
    state.characters[0]!.overheated = true;
    state.characters[0]!.stationaryShots = 3;
    const hot = run(state, compound('right', 'right'));
    expect(hot.events[0]?.type).toBe('invalidAction');
    expect(hot.state.characters[0]!.stationaryShots).toBe(3);
    hot.state.characters[1]!.invulnerableRoundsLeft = 1;
    const fired = run(hot.state, compound('right', 'right'));
    expect(fired.events.some(e => e.type === 'shotBlockedByInvulnerable')).toBe(true);
    expect(hp(fired.state)).toEqual([3, 3]);
    expect(fired.state.characters[0]).toMatchObject({ stationaryShots: 0, moveShootCooling: true });
    fired.state.characters[0]!.hp = 1;
    let next = run(fired.state, stay, shoot('left')).state;
    expect(next.characters[0]!.position).toBeNull();
    for (let i = 0; i < config.knockedDownRounds; i++) next = run(next, stay).state;
    expect(next.characters[0]).toMatchObject({ hp: config.maxHp, moveShootCooling: false, invulnerableRoundsLeft: config.invulnerableRounds });
    expect(getCharacterView(next, 'B1').state).not.toHaveProperty('rngState');
  });

  it('兩種 AI 都選用有明確收益的複合動作，控制策略仍維持合法', () => {
    const state = open(0);
    state.characters[1]!.position = { x: 4, y: 5 };
    state.flag = { status: 'onGround', position: { x: 5, y: 6 } };
    const view = getCharacterView(state, 'A1');
    for (const bot of ['codex', 'attacker'] as const) {
      const action = createPhase4Bot('M', bot, 11, 'A1')(view);
      expect(action).toEqual(compound('down', 'left'));
      const control = createPhase4Bot('M', bot, 11, 'A1', { forbidMoveShoot: true })(view);
      expect(control.type).not.toBe('moveShoot');
    }
  });

  it('柱子可提供兩條逃生路線，開闊處仍可能被預射攔旗', () => {
    const config = phase4Config('G');
    const state = open(11);
    for (const route of [['left', 'down', 'left', 'left', 'left', 'left'], ['down', 'left', 'left', 'left', 'left', 'left']] as const) {
      let node = state;
      for (const direction of route) node = resolveRound(node, { A1: move(direction), B1: stay }, config).state;
      expect(node.scores.A).toBe(1);
    }
    const exposed = open(12);
    expect(resolveRound(exposed, { A1: move('left'), B1: shoot('down') }, config).state.flag.status).toBe('onGround');
    expect(resolveRound(exposed, { A1: move('up'), B1: shoot('right') }, config).state.flag.status).toBe('onGround');
    expect(resolveRound(exposed, { A1: move('right'), B1: shoot('down') }, config).state.flag).toEqual(exposed.flag);
  });
});
