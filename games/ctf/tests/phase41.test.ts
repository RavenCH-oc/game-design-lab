import { describe, expect, it } from 'vitest';
import * as ep from '../playtest/dist/eight/core/index.ts';
import { createGeometry } from '../playtest/dist/eight/bots/codex/geometry.ts';
import { compound, move, shoot, stay } from '../phase4/tactics.ts';
import { contestConfig, getCharacterView, initialContestState, resolveContestRound, type ActionMap, type CollisionRules } from '../phase41/engine.ts';
import { createContestBot, legalActions } from '../phase41/dist/bots.ts';
import { contestFixture, fixedCases } from '../phase41/tactics.ts';

const both = { A1: move('right'), B1: move('left') };
const run = (v: CollisionRules, id: string, actions: ActionMap = both) =>
  resolveContestRound(contestFixture(v, id), actions, contestConfig(v));

describe('Phase 4.1 爭旗結算', () => {
  it('MC1 雙方純移動仍會反覆碰撞，同格移射從原位發射且落空', () => {
    let state = contestFixture('MC1', 'bounce');
    for (let i = 0; i < 3; i++) {
      const result = resolveContestRound(state, both, contestConfig('MC1'));
      expect(result.events.filter(e => e.type === 'moveBlocked')).toHaveLength(2);
      expect(result.events.some(e => e.type === 'shot')).toBe(false);
      state = result.state;
    }
    const fired = run('MC1', 'collision-shot', { A1: compound('right', 'right'), B1: move('left') });
    expect(fired.events).toContainEqual(expect.objectContaining({ type: 'shot', from: { x: 4, y: 5 }, endPosition: { x: 5, y: 5 }, range: 1, hitId: null }));
    expect(fired.state.characters[0]!.moveShootCooling).toBe(true);
    const miss = run('MC1', 'collision-miss', { A1: compound('right', 'up'), B1: move('left') });
    expect(miss.events).toContainEqual(expect.objectContaining({ type: 'shot', endPosition: { x: 4, y: 4 }, hitId: null }));
  });

  it('MC1 占位及交換可命中，牆、邊界及敵重生點都取消', () => {
    const occupied = run('MC1', 'occupied-hit', { A1: compound('right', 'right'), B1: stay });
    const swap = run('MC1', 'occupied-hit', { A1: compound('right', 'right'), B1: compound('left', 'left') });
    expect(occupied.state.characters[1]!.hp).toBe(2);
    expect(swap.state.characters.map(c => c.hp)).toEqual([2, 2]);
    for (const reason of ['wall', 'outOfBounds', 'enemySpawn']) {
      const state = contestFixture('MC1', 'bounce');
      if (reason === 'wall') state.map.walls.push({ x: 5, y: 5 });
      if (reason === 'outOfBounds') state.characters[0]!.position = { x: 10, y: 4 };
      if (reason === 'enemySpawn') state.characters[0]!.position = { x: 9, y: 5 };
      const r = resolveContestRound(state, { A1: compound('right', 'right') }, contestConfig('MC1'));
      expect(r.events).toContainEqual(expect.objectContaining({ type: 'moveBlocked', reason }));
      expect(r.events.some(e => e.type === 'shot')).toBe(false);
      expect(r.state.characters[0]!.moveShootCooling).toBe(false);
    }
  });

  it('MC2 兩次使用交替、未使用保持，交換仍彈回', () => {
    const config = contestConfig('MC2');
    const state = contestFixture('MC2', 'non-flag');
    const first = resolveContestRound(state, both, config);
    expect(first.events).toContainEqual({ type: 'collisionPriorityUsed', winner: 'A', next: 'B', position: { x: 5, y: 5 }, atFlag: false });
    expect(getCharacterView(first.state, 'A1').state.collisionPriority).toBe('B');
    const second = resolveContestRound(first.state, { A1: move('right'), B1: move('left') }, config);
    expect(second.state.collisionPriority).toBe('B');
    expect(second.events.filter(e => e.type === 'moveBlocked')).toHaveLength(2);
    const resetPositions = { ...second.state, characters: state.characters };
    const third = resolveContestRound(resetPositions, both, config);
    expect(third.state.collisionPriority).toBe('A');
    expect(third.state.characters[1]!.position).toEqual({ x: 5, y: 5 });
  });

  it('MC3 只在移動時的地面旗生效', () => {
    const config = contestConfig('MC3');
    for (const id of ['non-flag', 'announced', 'hidden', 'carried']) {
      const s = contestFixture('MC3', id);
      if (id === 'announced') s.flag = { status: 'announced', roundsLeft: 1, nextPosition: { x: 5, y: 5 } };
      if (id === 'hidden') s.flag = { status: 'hidden', roundsLeft: 1 };
      if (id === 'carried') s.flag = { status: 'carried', carrierId: 'A1' };
      const r = resolveContestRound(s, both, config);
      expect(r.events.filter(e => e.type === 'moveBlocked')).toHaveLength(2);
      expect(r.state.collisionPriority).toBe('A');
    }
    const picked = run('MC3', 'pickup', { A1: compound('right', 'right'), B1: compound('left', 'left') });
    expect(picked.state.flag).toEqual({ status: 'carried', carrierId: 'A1' });
    expect(picked.state.collisionPriority).toBe('B');
    expect(picked.events.some(e => e.type === 'shot')).toBe(false);
  });

  it('非優先方可預射反制，領先方也可憑優先權取得賽點', () => {
    const counter = run('MC3', 'counter', { A1: shoot('right'), B1: move('left') });
    expect(counter.events.some(e => e.type === 'flagPickedUp')).toBe(true);
    expect(counter.events).toContainEqual(expect.objectContaining({ type: 'flagDropped', reason: 'hit', characterId: 'B1' }));
    expect(counter.state.collisionPriority).toBe('B');
    const lead = run('MC3', 'leading', { A1: move('down'), B1: move('up') });
    const final = resolveContestRound(lead.state, { A1: move('left'), B1: shoot('upLeft') }, contestConfig('MC3'));
    expect(final.state.result?.winner).toBe('A');
    expect(final.state.collisionPriority).toBe('B');
  });

  it('旗重抽、倒地與重生保留原優先權', () => {
    const config = contestConfig('MC2');
    const state = contestFixture('MC2', 'flag', 'B');
    state.flagIdleRounds = config.flagRerollRounds - 1;
    state.characters[0]!.hp = 1;
    const first = resolveContestRound(state, { B1: shoot('left') }, config);
    expect(first.events).toContainEqual(expect.objectContaining({ type: 'flagRerolled' }));
    expect(first.events).toContainEqual(expect.objectContaining({ type: 'knockedDown', characterId: 'A1' }));
    let later = first.state;
    for (let i = 0; i < config.knockedDownRounds; i++) {
      const next = resolveContestRound(later, {}, config);
      expect(next.state.collisionPriority).toBe('B');
      later = next.state;
    }
    expect(later.characters[0]!.position).toEqual(later.map.spawnPoints.A);
  });

  it('相同種子同圖同旗 RNG，固定位置換優先側則勝方交換', () => {
    const config = contestConfig('MC3');
    const seeds = [671001, 671002, 671003, 671004, 671005, 671006, 671007, 671008];
    const sizes = new Map();
    for (const seed of seeds) {
      const old = ep.createInitialState({ ...ep.CTF_CONFIG, shootRange: 2 }, seed);
      const state = initialContestState(config, seed);
      expect(state.map).toEqual(old.map);
      expect(state.rngState).toBe(old.rngState);
      expect(state).toEqual(initialContestState(config, seed));
      const rounds = [old, state].map((start, i) => {
        let s = start;
        for (let ticks = 0; ticks < 4; ticks++) s = resolveContestRound(s, {}, i ? config : contestConfig('EP-N')).state;
        return s;
      });
      expect(rounds[0]?.flag).toEqual(rounds[1]?.flag);
      sizes.set(state.collisionPriority, (sizes.get(state.collisionPriority) ?? 0) + 1);
    }
    expect(sizes.get('A')).toBe(4);
    expect(sizes.get('B')).toBe(4);
    for (const side of ['A', 'B'] as const) {
      const state = contestFixture('MC3', 'flag', side);
      expect(resolveContestRound(state, both, config).state.flag).toEqual({ status: 'carried', carrierId: side + '1' });
    }
  });

  it('EP-N 候選、對手模型與結算都只有原 EP 能力，新案策略輸出合法', () => {
    const c = contestConfig('EP-N');
    const s = initialContestState(c, 671001);
    expect(s).toEqual(ep.createInitialState({ ...ep.CTF_CONFIG, shootRange: 2 }, 671001));
    expect(s.characters.every(ch => !Object.hasOwn(ch, 'moveShootCooling'))).toBe(true);
    let traces = 0;
    for (const item of fixedCases) {
      const v = item.rules;
      const node = contestFixture(v, item.id);
      for (const variant of [v, 'EP-N'] as const) {
        const config = contestConfig(variant);
        const view = structuredClone(node);
        if (variant === 'EP-N') {
          delete view.collisionPriority;
          for (const ch of view.characters) delete ch.moveShootCooling;
        }
        const action = createContestBot(variant, 'codex', node.seed, 'A1', { inspect(trace) {
          if (variant !== 'EP-N') return;
          expect([...trace.rows.map(r => r.action), ...trace.replies].every(a => a.type !== 'moveShoot')).toBe(true);
          traces++;
        } })(getCharacterView(view, 'A1'));
        expect(legalActions(view, view.characters[0]!, config, createGeometry(node.map, 2))).toContainEqual(action);
        expect(resolveContestRound(view, { A1: action }, config).events.some(e => e.type === 'invalidAction')).toBe(false);
      }
    }
    expect(traces).toBe(fixedCases.length);
  });
});
