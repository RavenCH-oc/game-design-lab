import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { resolve } from 'node:path';
import * as gs from '../../dist/ctf-v1.0/index.mjs';
import { policy, counter } from '../../games/ctf/phase51/variants.ts';
import { STEAL_REPLAY_VERSION } from '../../server/replay.ts';

const [group, directory] = process.argv.slice(2);
const production = ['hard', 'normal', 'easy'];
const version = 'phase61-1';
const current = ['tune', 'final'].includes(group);
const seedSets = {
  tune: Array.from({ length: 16 }, (_, i) => 861001 + i),
  final: Array.from({ length: 48 }, (_, i) => 861701 + i),
  official: Array.from({ length: 16 }, (_, i) => 860101 + i),
  dev: [860001, 860002, 860003, 860004],
  pilot: [860000],
};
assert(Object.hasOwn(seedSets, group) && directory, '用法：benchmark.mjs official|dev|pilot|tune|final 輸出目錄');
const seeds = seedSets[group];
const officialBots = ['codex', 'attacker', 'runner', 'random'];
const kinds = current ? [...production, 'codex', 'counter', 'attacker', 'runner'] : [...officialBots, 'race', 'trade', 'counter'];
const teams = ['A', 'B'];
const config = gs.getConfig();
const output = resolve(directory);
const write = (file, data) => writeFileSync(resolve(output, file), data + '\n', { flag: 'wx' });

function createBot(kind, id) {
  if (officialBots.includes(kind) || production.includes(kind)) return gs.createBot(kind, id);
  return kind === 'counter' ? counter('GS', id, config) : policy(kind, id, config);
}

// 私有欄位變動不能影響投影或初次決策。正式與研究策略走同一個投影入口。
const opening = gs.createInitialState(seeds[0]);
const view = gs.getCharacterView(opening, 'A1');
assert.deepEqual(Object.keys(view).sort(), ['selfId', 'state']);
assert.deepEqual(Object.keys(view.state).sort(),
  ['characters', 'flag', 'flagIdleRounds', 'knockdowns', 'lastFlagSpawn', 'map', 'phase', 'result', 'round', 'scores']);
const privateState = { ...opening, seed: 1, rngState: 2, secondRng: 3 };
const otherView = gs.getCharacterView(privateState, 'A1');
assert.deepEqual(view, otherView);
for (const kind of kinds) assert.deepEqual(createBot(kind, 'A1')(view), createBot(kind, 'A1')(otherView));
mkdirSync(output);

function play(seed, a, b, capture = false) {
  const id = [seed, a, b].join('-');
  let state = gs.createInitialState(seed);
  const initial = gs.toPublicState(state);
  const rounds = [];
  const stats = Object.fromEntries([a, b].map((kind, i) => [teams[i], {
    kind, ...(current && { converted: 0, retaken: 0 }), pickups: 0, steals: 0, losses: 0, drops: 0, shots: 0, moveShots: 0, moveShotHits: 0,
    blocked: 0, stays: 0, decisionUs: [],
  }]));
  const bots = Object.fromEntries(state.characters.map(c => [c.id, createBot(stats[c.team].kind, c.id)]));
  let scoreless = 0, quiet = 0, maxScoreless = 0, maxQuiet = 0;
  let inert = 0, maxInert = 0;
  let transfer;
  while (!state.result) {
    const actions = {};
    for (const c of state.characters) {
      if (!c.position) continue;
      const publicView = gs.getCharacterView(state, c.id);
      const start = performance.now();
      const action = bots[c.id](publicView);
      stats[c.team].decisionUs.push(Math.round((performance.now() - start) * 1000));
      assert(action && action.type !== 'throwFlag', id);
      actions[c.id] = action;
      if (action.type === 'stay') stats[c.team].stays++;
    }
    const { state: next, events } = gs.resolveRound(state, actions);
    const side = id => stats[state.characters.find(c => c.id === id).team];
    for (const [i, event] of events.entries()) {
      assert(event.type !== 'invalidAction', id + ' 第 ' + next.round + ' 回合 ' + JSON.stringify(event));
      if (current && transfer && event.type === 'scored' && transfer.id === event.characterId) {
        side(transfer.id).converted++;
        transfer = undefined;
      }
      if (current && event.type === 'flagDropped') {
        if (transfer && next.round === transfer.round + 1 && event.reason !== 'dropped') side(transfer.id).retaken++;
        transfer = undefined;
        if (event.reason !== 'dropped') transfer = { id: events[i + 1].characterId, round: next.round };
      }
      if (event.type === 'flagPickedUp') {
        side(event.characterId).pickups++;
        if (events[i - 1]?.type === 'flagDropped' && events[i - 1].reason !== 'dropped') side(event.characterId).steals++;
      }
      if (event.type === 'flagDropped') side(event.characterId)[event.reason === 'dropped' ? 'drops' : 'losses']++;
      if (event.type === 'moveBlocked') side(event.characterId).blocked++;
      if (event.type === 'shot') {
        const actor = side(event.shooterId);
        actor.shots++;
        if (event.moveShoot) {
          actor.moveShots++;
          if (events.some(e => e.type === 'damaged' && e.byId === event.shooterId)) actor.moveShotHits++;
        }
      }
    }
    scoreless = events.some(e => e.type === 'scored') ? 0 : scoreless + 1;
    quiet = events.some(e => ['scored', 'flagPickedUp', 'damaged'].includes(e.type)) ? 0 : quiet + 1;
    maxScoreless = Math.max(maxScoreless, scoreless);
    maxQuiet = Math.max(maxQuiet, quiet);
    inert = events.some(e => ['moved', 'shot', 'scored', 'flagPickedUp', 'flagDropped'].includes(e.type)) ? 0 : inert + 1;
    maxInert = Math.max(maxInert, inert);
    if (capture) rounds.push({ round: next.round, actions, events, state: gs.toPublicState(next) });
    state = next;
  }
  assert.equal(stats.A.steals + stats.B.steals, stats.A.losses + stats.B.losses, id);
  const { scores, knockdowns, result } = state;
  const row = { id, seed, stats, scores, knockdowns, result, rounds: state.round, maxScoreless, maxQuiet, ...(current && { maxInert }) };
  if (!capture) return row;
  const replay = {
    id, version: STEAL_REPLAY_VERSION, rules: 'GS', config, seed, map: initial.map, initial, rounds,
    players: Object.fromEntries(teams.map(team => [team, {
      nickname: stats[team].kind, botId: stats[team].kind, botVersion: production.includes(stats[team].kind) ? version : 'phase51-1',
    }])),
    roundCount: state.round, status: 'finished', scores, knockdowns, result,
  };
  assert.deepEqual(gs.verifyReplay(replay), gs.toPublicState(state));
  return { row, replay };
}

const start = performance.now();
const rows = [];
for (const seed of seeds) for (const [i, a] of kinds.entries()) for (const b of kinds.slice(i)) {
  rows.push(play(seed, a, b));
  if (a !== b) rows.push(play(seed, b, a));
}
write('matches.jsonl', rows.map(row => JSON.stringify(row)).join('\n'));
write('run.json', JSON.stringify({
  group, seeds, kinds, matches: rows.length, rules: 'GS', botVersion: current ? version + ' / phase51-1' : 'phase51-1', config,
  baseline: execFileSync('git', ['rev-parse', current ? '38a140a' : 'ctf-v1.0-rc.1^{}'], { encoding: 'utf8' }).trim(),
  node: process.version, platform: process.platform, cpu: cpus()[0].model,
  elapsedMs: Math.round(performance.now() - start),
}, null, 2));

if (['official', 'final'].includes(group)) {
  const most = (cases, metric) => cases.reduce((best, row) => metric(row) > metric(best) ? row : best);
  const official = rows.filter(r => teams.every(team => officialBots.includes(r.stats[team].kind)));
  const hard = rows.filter(r => r.stats.A.kind === 'hard' && r.stats.B.kind !== 'hard');
  const defeats = hard.filter(r => r.result.winner === 'B');
  const selected = current ? {
    loss: most(defeats.length ? defeats : hard, r => r.scores.B - r.scores.A),
    retake: most(hard, r => r.stats.A.retaken + r.stats.B.retaken),
    stall: most(rows.filter(r => teams.every(t => production.includes(r.stats[t].kind))), r => r.maxQuiet),
  } : {
    'official-quiet': most(official, r => r.maxQuiet),
    'official-steals': most(official, r => r.stats.A.steals + r.stats.B.steals),
    'research-blocked': most(rows, r => r.stats.A.blocked + r.stats.B.blocked),
  };
  for (const [name, original] of Object.entries(selected)) {
    const { row, replay } = play(original.seed, original.stats.A.kind, original.stats.B.kind, true);
    const withoutTiming = ({ stats, ...rest }) => ({
      ...rest, stats: teams.map(team => {
        const { decisionUs, ...counts } = stats[team];
        return counts;
      }),
    });
    assert.deepEqual(withoutTiming(row), withoutTiming(original));
    write(name + '.json', JSON.stringify(replay));
  }
}
console.log(`${group} · ${rows.length} 場 · ${((performance.now() - start) / 1000).toFixed(1)} 秒`);
