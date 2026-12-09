import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout } from 'node:timers/promises';
import { gzipSync } from 'node:zlib';
import { createGeometry } from '../../games/ctf/playtest/dist/eight/bots/codex/geometry.ts';
import { createBot as historicalBot } from '../../games/ctf/playtest/dist/eight/bots/index.ts';
import { createPhase4Bot } from '../../games/ctf/phase4/bots.ts';
import { createContestBot, legalActions } from '../../games/ctf/phase41/dist/bots.ts';
import * as core from '../../games/ctf/phase41/engine.ts';
import design from './design.json' with { type: 'json' };

const raw = new URL('./raw/', import.meta.url);
const replays = new URL('./replays/', import.meta.url);
const progress = new URL('progress.log', raw);
const record = (name, value) => writeFileSync(new URL(name + '.json', raw), JSON.stringify(value, null, 2) + '\n');
const body = new Set(['sameTarget', 'swap', 'occupied']);
const count = (xs, fn) => xs.filter(fn).length;
const sum = (xs, fn) => xs.reduce((n, x) => n + fn(x), 0);
const add = (o, key) => { o[key] = (o[key] ?? 0) + 1; };
const other = core.otherTeam;

function setup(v, seed) {
  const config = core.contestConfig(v === 'EP' ? 'EP-N' : v);
  const initial = core.initialContestState(config, seed);
  return { config, initial };
}

function choiceCount(s, config, geo) {
  const choices = s.characters.map(c => legalActions(s, c, config, geo));
  const home = c => Math.min(...core.scoringCells(c.team, s.map, config).map(g => geo.distance(c.position, g, c.team)));
  const target = s.flag.status === 'onGround' ? s.flag.position : s.flag.status === 'announced'
    ? s.flag.nextPosition : s.flag.status === 'carried' ? s.characters.find(c => c.id === s.flag.carrierId).position : null;
  const matrix = choices[0].map(A1 => choices[1].map(B1 => core.resolveContestRound(s, { A1, B1 }, config)));
  return choices.map((mine, i) => {
    const c = s.characters[i], opponent = s.characters[1 - i];
    const vectors = mine.map((_, j) => choices[1 - i].map((_, k) => {
      const { state, events } = i === 0 ? matrix[j][k] : matrix[k][j];
      const next = state.characters[i], rival = state.characters[1 - i];
      const moved = events.find(e => e.type === 'moved' && e.characterId === c.id);
      const advance = !moved || !target ? 0 :
        (s.flag.status === 'carried' && s.flag.carrierId === c.id ? home(c) - home({ ...c, position: moved.to }) :
          geo.distance(c.position, target, c.team) - geo.distance(moved.to, target, c.team));
      const carrier = state.flag.status === 'carried' ? state.flag.carrierId : null;
      return 100 * (state.scores[c.team] - s.scores[c.team] - state.scores[opponent.team] + s.scores[opponent.team]) +
        16 * (carrier === c.id ? 1 : carrier === opponent.id ? -1 : 0) + 5 * (next.hp - c.hp) -
        4 * (rival.hp - opponent.hp) + 2 * advance - Number(Boolean(next.moveShootCooling)) + (moved ? 0.25 : 0);
    }));
    const distinct = [...new Map(vectors.map(v => [JSON.stringify(v), v])).values()];
    return count(distinct, row => !distinct.some(r => r.every((x, j) => x >= row[j]) && r.some((x, j) => x > row[j])));
  });
}

function play(job) {
  const { v, seed, a, b, trace } = job;
  const { config, initial } = setup(v, seed);
  const geo = createGeometry(initial.map, config.shootRange);
  const makeBot = v === 'EP' ? (id, self) => historicalBot(id, seed, self, config)
    : v === 'M' ? (id, self) => createPhase4Bot(v, id, seed, self)
      : (id, self) => createContestBot(v, id, seed, self);
  const bots = [makeBot(a, 'A1'), makeBot(b, 'B1')];
  const output = trace ? [{ ...job, initial, config }] : null;
  const row = { ...job, initialPriority: initial.collisionPriority ?? null, actions: {}, msShots: 0, msHits: 0,
    msCancelled: {}, blockedShot: 0, blockedHit: 0, hits: 0, shots: 0, kos: 0, cold: 0, collision: 0,
    sameRuns: 0, longest: 0, repeats: 0, flags: [], points: [], priorityUses: [], priorityCounters: [], choices: [] };
  const visited = new Set(), hash = createHash('sha256');
  let s = initial, cold = 0, streak = 0, cycle = null, previousCell = null;
  while (!s.result) {
    if (design.choiceSampleRounds.includes(s.round + 1) && s.characters.every(c => c.position)) {
      row.choices.push(...choiceCount(s, config, geo));
    }
    const actions = Object.fromEntries(s.characters.flatMap((c, i) => c.position
      ? [[c.id, bots[i](core.getCharacterView(s, c.id))]] : []));
    const { state, events } = core.resolveContestRound(s, actions, config);
    assert(!events.some(e => e.type === 'invalidAction' || (e.type === 'moveBlocked' && !body.has(e.reason))),
      JSON.stringify({ job, round: s.round + 1, actions, events }));
    for (const action of Object.values(actions)) add(row.actions, action.type);
    const blocked = events.filter(e => e.type === 'moveBlocked' && body.has(e.reason));
    row.collision += blocked.length;
    const bothBlocked = count(blocked, e => e.reason === 'sameTarget') === 2;
    const cell = bothBlocked ? core.step(blocked[0].from, blocked[0].direction) : null;
    if (cell) {
      if (!previousCell || !core.samePosition(cell, previousCell)) { streak = 0; row.sameRuns++; }
      row.longest = Math.max(++streak, row.longest);
    }
    previousCell = cell;
    if (events.some(e => e.type === 'scored' || e.type === 'knockedDown')) {
      if (cold >= 30) row.cold += cold;
      cold = 0;
    } else cold++;
    const use = events.find(e => e.type === 'collisionPriorityUsed');
    if (use) row.priorityUses.push({ r: state.round, ...use, scoreBefore: s.scores, pickup: events.some(e => e.type === 'flagPickedUp') });
    const pickup = events.find(e => e.type === 'flagPickedUp');
    if (pickup && s.collisionPriority) {
      const picker = s.characters.find(c => c.id === pickup.characterId);
      const guard = s.characters.find(c => c.team !== picker.team);
      const counter = events.some(e => e.type === 'flagDropped' && e.characterId === picker.id &&
        e.reason !== 'dropped' && actions[guard.id]?.type === 'shoot');
      if (counter && s.collisionPriority === picker.team) row.priorityCounters.push({ r: state.round, by: guard.team });
    }
    for (const [id, act] of Object.entries(actions)) {
      if (act.type !== 'moveShoot') continue;
      const shot = events.find(e => e.type === 'shot' && e.shooterId === id && e.moveShoot);
      const block = blocked.find(e => e.characterId === id);
      if (!shot) { add(row.msCancelled, block?.reason ?? (pickup?.characterId === id ? 'pickup' : 'other')); continue; }
      row.msShots++;
      if (shot.hitId) row.msHits++;
      if (block) {
        row.blockedShot++;
        if (events.some(e => e.type === 'damaged' && e.byId === id)) row.blockedHit++;
      }
    }
    for (const e of events) {
      if (e.type === 'shot') row.shots++;
      if (e.type === 'damaged') row.hits++;
      if (e.type === 'knockedDown') row.kos++;
      if (e.type === 'flagAppeared') {
        cycle = { position: e.position, first: null, end: null, priority: null, used: false };
        row.flags.push(cycle);
      }
      if (e.type === 'flagPickedUp' && cycle && !cycle.first) {
        cycle.first = e.characterId;
        cycle.priority = s.collisionPriority ?? null;
        cycle.used = Boolean(use);
      }
      if (e.type === 'scored' || e.type === 'flagRerolled') {
        if (cycle) cycle.end = e.type === 'scored' ? e.characterId : 'reroll';
        cycle = null;
      }
      if (e.type === 'scored') row.points.push(e.team);
    }
    const fingerprint = JSON.stringify([state.characters, state.flag, state.scores, state.knockdowns, state.collisionPriority]);
    if (visited.has(fingerprint)) row.repeats++;
    visited.add(fingerprint);
    const frame = { actions, events, state };
    hash.update(JSON.stringify(frame));
    if (output) output.push(frame);
    s = state;
  }
  if (cold >= 30) row.cold += cold;
  if (output) writeFileSync(new URL(`${job.group}-${v}-${seed}-${a}-${b}.jsonl.gz`, replays),
    gzipSync(output.map(r => JSON.stringify(r)).join('\n') + '\n'));
  return { ...row, rounds: s.round, scores: s.scores, winner: s.result.winner, reason: s.result.reason, hash: hash.digest('hex') };
}

async function main() {
  const gate = process.argv[2];
  assert(gate, '以 run-low.ps1 啟動 Windows 低資源批次');
  for (let i = 0; i < 200 && !existsSync(gate); i++) await setTimeout(100);
  const resource = JSON.parse(readFileSync(gate, 'utf8').replace(/^\uFEFF/, ''));
  assert.equal(resource.pid, process.pid);
  mkdirSync(raw, { recursive: true });
  const matchesFile = new URL('matches.jsonl', raw);
  writeFileSync(matchesFile, '', { flag: 'wx' });
  mkdirSync(replays, { recursive: true });
  writeFileSync(progress, '');
  record('execution', { ...resource, node: process.version });
  const rows = [];
  const run = (group, seeds, variants, pairs) => {
    for (const [i, seed] of seeds.entries()) {
      const reference = setup('M', seed).initial;
      for (const v of variants) {
        const { initial } = setup(v, seed);
        assert.deepEqual(initial.map, reference.map);
        assert.equal(initial.rngState, reference.rngState);
      }
      for (const [a, b] of pairs) for (const v of variants) {
        assert(rows.length < design.maxGames);
        rows.push(play({ group, v, seed, a, b, trace: i === 0 && a === 'codex' }));
        appendFileSync(new URL('matches.jsonl', raw), JSON.stringify(rows.at(-1)) + '\n');
        appendFileSync(progress, `${rows.length}/${design.maxGames} ${group} ${seed} ${a}/${b} ${v}\n`);
      }
    }
  };
  const variants = design.variants;
  run('primary', design.primary, variants, [['codex', 'codex']]);
  run('mixed', design.mixed, variants.slice(2), [['codex', 'attacker'], ['attacker', 'codex']]);
  const rank = v => sum(['primary', 'mixed'], g => {
    const group = rows.filter(r => r.v === v && r.group === g);
    return 100 * sum(group, r => r.collision) / sum(group, r => r.rounds);
  }) / 2;
  const ranking = ['MC3', 'MC2', 'MC1'].map(v => ({ v, metric: rank(v) })).sort((a, b) => a.metric - b.metric);
  const candidate = ranking[0].metric < rank('M') ? ranking[0].v : null;
  record('selection', { ranking, m: rank('M'), candidate });
  if (candidate) run('holdout', design.holdout, ['M', candidate], [['codex', 'codex']]);
  record('execution', { ...resource, node: process.version, completeGames: rows.length });
}

try { await main(); }
catch (error) {
  mkdirSync(raw, { recursive: true });
  writeFileSync(new URL('run-error.log', raw), error.stack + '\n');
  process.exitCode = 1;
}
