import { describe, expect, it } from 'vitest';
import { scenarioOpening } from '../../../../server/scenarios.ts';
import { engineFor } from '../../playtest/engine.ts';
import { roomConfig } from '../../playtest/rules.ts';
import { getCharacterView, toPublicState } from '../../phase5/flags.ts';
import { arena, actionOf } from '../arena.ts';

const gs = engineFor('GS');
const config = roomConfig('GS');

describe('GS 大師', () => {
  it('公開歷史相同時，房間種子和私有亂數不影響決策，也不修改視野', () => {
    const first = gs.createBot('master', 1, 'B1', config);
    const second = gs.createBot('master', 42, 'B1', config);
    let s = gs.createInitialState(config, 861707);
    const attacker = gs.createBot('hard', 1, 'A1', config);
    for (let i = 0; i < 35 && !s.result; i++) {
      const a = getCharacterView(s,'B1');
      const b = getCharacterView({ ...s, seed: 2, rngState: 3, secondRng: 4 },'B1');
      expect(a.state).not.toHaveProperty('seed');
      expect(a.state).not.toHaveProperty('rngState');
      expect(b.state).not.toHaveProperty('secondRng');
      const before = structuredClone(a);
      const B1 = s.characters[1]!.position ? first(a) : undefined;
      expect(a).toEqual(before);
      expect(s.characters[1]!.position ? second(b) : undefined).toEqual(B1);
      const A1 = s.characters[0]!.position ? attacker(getCharacterView(s,'A1')) : undefined;
      const result = gs.resolveRound(s, { A1, B1 }, config);
      expect(result.events.some(e => e.type === 'invalidAction')).toBe(false);
      s = result.state;
    }
  });

  it('對手遠在重生點且有安全最短路，直接踏入旗格', () => {
    const s = gs.createInitialState(config, 890001);
    s.round = 21;
    s.flag = { status: 'onGround', position: { x: 6, y: 2 } };
    s.flagIdleRounds = 4;
    s.characters[0]!.invulnerableRoundsLeft = 2;
    s.characters[1]!.position = { x: 6, y: 1 };
    const B1 = gs.createBot('master', 0, 'B1', config)(getCharacterView(s, 'B1'));
    expect(B1).toEqual({ type: 'move', direction: 'down' });
  });

  it('賽點踏入得分排優先於躲避射擊', () => {
    const s = scenarioOpening('steal-line');
    const B1 = gs.createBot('master', 1, 'B1', config)(getCharacterView(s,'B1'));
    const out = gs.resolveRound(s, { B1, A1: {type:'shoot',direction:'right'} }, config);
    expect(out.state.result?.winner).toBe('B');
  });

  it('持旗被封在底線角落時，能換路脫離反覆碰撞', () => {
    let s = gs.createInitialState(config, 862810);
    s.round = 66;
    s.scores = { A:2, B:1 };
    s.flag = { status:'carried', carrierId:'A1' };
    s.lastFlagSpawn = s.map.safeFlagCells![0]!;
    s.flagIdleRounds = 1;
    Object.assign(s.characters[0]!, { position:{ x:1,y:10 }, hp:2 });
    Object.assign(s.characters[1]!, { position:{ x:0,y:9 }, hp:2, stationaryShots:1 });
    const carrier = gs.createBot('master', 0, 'A1', config);
    const guard = gs.createBot('hard', 0, 'B1', config);
    for (let i=0; i<50 && !s.result; i++) {
      const A1 = s.characters[0]!.position ? carrier(getCharacterView(s,'A1')) : undefined;
      const B1 = s.characters[1]!.position ? guard(getCharacterView(s,'B1')) : undefined;
      s = gs.resolveRound(s, { A1, B1 }, config).state;
    }
    expect(s.result?.winner).toBe('A');
  });

  it.each(['steal-risk', 'steal-line', 'steal-chase'] as const)('%s 的同步推演與 GS 一致', scenario => {
    const s = scenarioOpening(scenario);
    const g = arena(s.map, config, 'B');
    const n = g.read(toPublicState(s));
    for (const a of g.choices(n,true)) for (const b of g.choices(n,false)) {
      const out = gs.resolveRound(s, { A1: actionOf(b), B1: actionOf(a) }, config);
      expect(g.resolve(n,a,b)).toEqual(g.read(toPublicState(out.state)));
    }
  });
});
