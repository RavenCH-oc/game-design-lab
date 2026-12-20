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
