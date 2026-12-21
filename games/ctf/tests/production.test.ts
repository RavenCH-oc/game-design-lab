import { expect, it } from 'vitest';
import { engineFor } from '../playtest/engine.ts';
import { roomConfig, type Action } from '../playtest/rules.ts';
import { getCharacterView } from '../phase5/flags.ts';

const engine = engineFor('GS');
const config = roomConfig('GS');

function match(seed: number, a: string, b: string) {
  let state = engine.createInitialState(config, seed);
  const bots = [a, b].map((kind, i) => engine.createBot(kind, seed, state.characters[i]!.id, config));
  const log = [];
  while (!state.result) {
    const actions: Record<string, Action> = {};
    state.characters.forEach((c, i) => {
      if (c.position) actions[c.id] = bots[i]!(getCharacterView(state, c.id));
    });
    const out = engine.resolveRound(state, actions, config);
    if (out.events.some(e => e.type === 'invalidAction')) throw Error(JSON.stringify({ seed, actions }));
    log.push([actions, out.events]);
    state = out.state;
  }
  return { log, result: state.result };
}

it('三檔 GS 每檔各打 50 場，動作合法且重建後可重現', () => {
  for (const [a, b] of [['easy', 'normal'], ['normal', 'hard'], ['hard', 'easy']] as const) {
    for (let i = 0; i < 25; i++) {
      const seed = 860001 + i;
      const first = match(seed, a, b);
      if (i === 0) expect(match(seed, a, b)).toEqual(first);
    }
  }
}, 30000);

it('普通會切入持旗者的返家路線，移射預判繞柱的下一格', () => {
  const s = engine.createInitialState(config, 890001);
  s.round = 32;
  s.flag = { status: 'carried', carrierId: 'B1' };
  s.characters[0]!.position = { x: 3, y: 6 };
  s.characters[1]!.position = { x: 5, y: 7 };
  s.characters[1]!.hp = 1;
  const A1 = engine.createBot('normal', 0, 'A1', config)(getCharacterView(s, 'A1'));
  expect(A1).toEqual({ type: 'moveShoot', moveDirection: 'right', shootDirection: 'right' });
  const out = engine.resolveRound(s, { A1, B1: { type: 'move', direction: 'up' } }, config);
  expect(out.state.flag).toEqual({ status: 'carried', carrierId: 'A1' });
});

it('普通持旗被簡單封住出口時能繞出角落，不在兩格間閃到時間結束', () => {
  const game = match(891072, 'normal', 'easy');
  expect(game.log.length).toBeLessThan(120);
  expect(game.result?.winner).toBe('A');
});
