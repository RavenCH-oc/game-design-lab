import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// 相同輸入不可改寫原局。比對包含 RNG 的完整狀態及事件陣列順序。
export function checkReplays(gs, old) {
  let records = 0, frames = 0, tactics = 0;
  function step(state, actions) {
    const before = structuredClone(state);
    const out = gs.resolveRound(state, actions);
    assert.deepEqual(state, before);
    assert.deepEqual(out, old.resolveRound(before, actions));
    return out;
  }

  for (const folder of ['phase5.1/replays', 'phase6.0/official', 'phase6.1/final', 'phase6.2/final', 'phase6.3/replays']) {
    const dir = new URL('../../../research/' + folder + '/', import.meta.url);
    for (const name of readdirSync(dir).filter(f => f.endsWith('.json'))) {
      const r = JSON.parse(readFileSync(new URL(name, dir)));
      if (!Array.isArray(r.rounds)) continue;
      assert.deepEqual(gs.verifyReplay(r), old.verifyReplay(r), name);
      records++;
      frames += r.rounds.length;
      if (name !== '890001-direct-master.json') continue;
      let state = gs.createInitialState(r.seed);
      const master = gs.createBot('master', 'B1');
      for (const f of r.rounds) {
        if (state.characters[1].position) {
          const action = master(gs.getCharacterView(state, 'B1'));
          assert.deepEqual(action, f.actions.B1);
          if (f.round === 18) assert.equal(action.type, 'dropFlag');
        }
        state = step(state, f.actions).state;
        if (f.round === 21) {
          assert(f.events.some(e => e.type === 'flagPickedUp' && e.characterId === 'B1'));
          assert.equal(state.flag.carrierId, 'B1');
          tactics++;
        }
      }
      r.rounds[0].events.length = 0;
      assert.throws(() => gs.verifyReplay(r));
    }
  }

  assert.equal(tactics, 1);
  assert.equal(records, 28);
  assert.equal(frames, 2506);
  const shot = { type: 'shoot', direction: 'right' };
  const right = { type: 'move', direction: 'right' };
  for (const scenario of ['steal-line', 'steal-risk', 'steal-chase']) {
    const s = old.createInitialState(750501);
    s.round = 19;
    s.scores = { A: 1, B: 2 };
    const line = scenario === 'steal-line', risk = scenario === 'steal-risk';
    s.characters[0].position = { x: line ? 8 : 4, y: 5 };
    s.characters[1].position = { x: line ? 9 : risk ? 7 : 5, y: 5 };
    s.lastFlagSpawn = { x: 5, y: 5 };
    s.flag = risk ? { status: 'onGround', position: s.lastFlagSpawn } : { status: 'carried', carrierId: 'B1' };
    const actions = risk ? { A1: right, B1: { type: 'shoot', direction: 'left' } } : { A1: shot, B1: right };
    const { state, events } = step(s, actions);
    if (line) assert.equal(state.result.winner, 'B');
    else assert.equal(state.flag.carrierId, risk ? 'B1' : 'A1');
    const record = {
      id: scenario, players: { A: { nickname: 'A', botId: null }, B: { nickname: 'B', botId: null } },
      version: gs.replayVersion, rules: 'GS', config: gs.getConfig(), seed: s.seed, scenario, map: s.map,
      initial: gs.toPublicState(s), rounds: [{ round: 20, actions, events, state: gs.toPublicState(state) }],
      roundCount: 20, status: line ? 'finished' : 'playing', result: state.result,
      scores: state.scores, knockdowns: state.knockdowns,
    };
    assert.deepEqual(gs.verifyReplay(record), old.verifyReplay(record));
    if (scenario !== 'steal-chase') continue;
    const view = gs.toPublicState(s);
    assert(!gs.isLegalAction(view, 'A1', { ...shot, extra: 1 }));
    assert(!gs.isLegalAction(view, 'A1', { type: 'move', direction: 'upRight' }));
    assert(!gs.isLegalAction(view, 'B1', shot));
    assert(step(s, { B1: shot }).events.some(e => e.type === 'invalidAction'));
    s.characters[1].hp = 1;
    let down = step(s, { A1: shot }).state;
    assert.equal(down.flag.carrierId, 'A1');
    for (let i = 0; i < 2; i++) down = step(down, {}).state;
    assert.equal(down.characters[1].invulnerableRoundsLeft, 2);
    s.characters[1].invulnerableRoundsLeft = 1;
    assert.equal(step(s, { A1: shot }).state.flag.carrierId, 'B1');
  }
  return { records, frames, scenarios: 3 };
}
