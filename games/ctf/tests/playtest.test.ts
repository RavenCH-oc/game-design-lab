import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { getCharacterView } from '../core/index.ts';
import { engineFor } from '../playtest/engine.ts';
import { roomConfig, type Action, type RulesId } from '../playtest/rules.ts';

describe('真人試玩核心', () => {
  it('六種模式對局與原研究的完整動作、事件及場面雜湊一致', () => {
    const fixtures = [
      ['A', 'phase2/raw/explore-A-original', 71001],
      ['CP', 'phase2/raw/confirm-CP-fixed', 371001],
      ['EP', 'phase2/raw/confirm-EP-fixed', 371001],
      ['W', 'phase3/raw/formal-W', 571031],
      ['T', 'phase3/raw/formal-T', 571002],
      ['TW', 'phase3/raw/formal-TW', 571012],
    ] as const;
    for (const [variant, file, seed] of fixtures) {
      const data = gunzipSync(readFileSync(new URL(`../../../research/${file}.jsonl.gz`, import.meta.url)));
      const expected = data.toString().trim().split('\n').map(line => JSON.parse(line))
        .find(row => row.seed === seed && row.a === 'codex' && row.b === 'codex')?.hash;
      expect(expected).toMatch(/^[0-9a-f]{64}$/);
      const config = roomConfig(variant);
      const engine = engineFor(variant);
      let state = engine.createInitialState(config, seed);
      const bots = state.characters.map(c => engine.createBot('codex', seed, c.id, config));
      const digest = createHash('sha256');
      while (!state.result) {
        const actions: Record<string, Action> = {};
        state.characters.forEach((c, i) => {
          if (c.position) actions[c.id] = bots[i]!(getCharacterView(state, c.id));
        });
        const { state: next, events } = engine.resolveRound(state, actions, config);
        digest.update(JSON.stringify([actions, events, next]));
        state = next;
      }
      expect(digest.digest('hex')).toBe(expected);
    }
  }, 30_000);

  it('四向移動共用，斜射只在 E+P 可用且經牆角上一格', () => {
    for (const rules of ['A', 'CP', 'EP'] as const satisfies readonly RulesId[]) {
      const engine = engineFor(rules);
      const config = roomConfig(rules);
      const state = engine.createInitialState(config, 42);
      state.map.walls = [{ x: 4, y: 3 }];
      state.characters[0]!.position = { x: 3, y: 3 };
      state.characters[1]!.position = { x: 4, y: 4 };
      const shooting = engine.resolveRound(state, { A1: { type: 'shoot', direction: 'downRight' } }, config);
      expect(shooting.events.some(e => e.type === 'damaged')).toBe(rules === 'EP');
      expect(shooting.events.some(e => e.type === 'invalidAction')).toBe(rules !== 'EP');
      expect(engine.resolveRound(state, { A1: { type: 'move', direction: 'downRight' } }, config).events)
        .toContainEqual(expect.objectContaining({ type: 'invalidAction' }));
    }
  });
});
