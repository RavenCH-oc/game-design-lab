import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import * as ep from '../../games/ctf/playtest/dist/eight/core/index.ts';
import * as w from '../phase3/dist/core/index.ts';
import { createBot as epBot } from '../../games/ctf/playtest/dist/eight/bots/index.ts';
import { createBot as wBot } from '../phase3/dist/bots/index.ts';
import { legalActions as epCandidates } from '../../games/ctf/playtest/dist/eight/bots/codex/index.ts';
import { legalActions as wCandidates } from '../phase3/dist/bots/codex/index.ts';
import { createGeometry } from '../../games/ctf/playtest/dist/eight/bots/codex/geometry.ts';
import { selectWalls } from '../phase3/mechanics.ts';
import * as phase4 from '../../games/ctf/phase4/engine.ts';
import { createPhase4Bot, legalActions } from '../../games/ctf/phase4/bots.ts';

const man = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const bodyBlocks = ['occupied', 'sameTarget', 'swap'];
const emptyTiming = () => ({ n: 0, ms: 0, max: 0, candidates: 0, root: 0, replies: 0, simulations: 0, measured: 0 });
const increment = (object, key) => { object[key] = (object[key] ?? 0) + 1; };

export function setup(v, seed) {
  const config = { ...ep.CTF_CONFIG, shootRange: 2 };
  if (v === 'EP' || v === 'W') {
    const engine = v === 'EP' ? ep : w;
    const state = engine.createInitialState(config, seed);
    if (v === 'W') state.map.breakable = selectWalls(state.map, seed);
    return { state, config, engine };
  }
  return { state: phase4.createPhase4State(v, seed), config: phase4.phase4Config(v), engine: phase4 };
}

const compact = s => [s.characters, s.flag, s.scores, s.knockdowns, s.map.walls];
const flagPosition = s => s.flag.status === 'announced' ? s.flag.nextPosition :
  s.flag.status === 'onGround' ? s.flag.position : s.flag.status === 'carried'
    ? s.characters.find(c => c.id === s.flag.carrierId)?.position : null;

export function play(v, seed, a, b, trace = false) {
  const { state: start, config, engine } = setup(v, seed);
  let s = start;
  const m = { v, seed, a, b, actions: {}, shots: { moveShoot: { n: 0, hit: 0, damage: 0 }, shoot: { n: 0, hit: 0, damage: 0 } },
    cancelled: {}, body: 0, narrow: 0, invalid: 0, terrain: 0, extraHits: 0, cool: 0, coolDamage: 0, coolFlagLoss: 0,
    coolPositionLoss: 0, moveShootChains: 0, firstPickups: [], points: [], flags: [], milestones: {}, quiet: [],
    repeats: 0, roles: 0, carry: 0, stalled: 0, covered: 0, robustCovered: 0, intercepts: 0, safeForward: 0,
    near: [], choices: { sample: 0, effective: 0, forced: 0, onlyWait: 0, predictedShots: 0, lowHpEscape: 0, lowHp: 0 },
    intent: {}, timing: { A: emptyTiming(), B: emptyTiming() } };
  const records = trace ? [{ v, seed, a, b, initial: start }] : null;
  const hash = createHash('sha256');
  const seen = new Set();
  const lastMoveShot = new Map();
  const bots = [a, b].map((id, i) => {
    const team = i === 0 ? 'A' : 'B';
    if (v === 'EP' || v === 'G') return epBot(id, seed, team + '1', config);
    if (v === 'W') return wBot(id, seed, team + '1', config);
    return createPhase4Bot(v, id.replace('-control', ''), seed, team + '1', {
      forbidMoveShoot: id.endsWith('-control'), observe(cost) {
        const t = m.timing[team];
        t.measured++;
        t.root += cost.rootActions;
        t.replies += cost.rootReplies;
        t.simulations += cost.simulations;
      },
    });
  });
  let geometry = createGeometry(s.map, config.shootRange);
  const home = (c, p = c.position) => p ? Math.min(...engine.scoringCells(c.team, s.map, config).map(g => geometry.distance(p, g, c.team))) : 999;
  const candidates = c => legalActions(s, c, config, geometry);
  const stepAfter = (c, e) => e.find(x => x.type === 'moved' && x.characterId === c.id)?.to ?? c.position;
  let quiet = 0, near = 0, cycle = null, previousRole = null;

  function evaluateBranch(node, events, c) {
    const next = node.characters.find(x => x.id === c.id);
    const rival = node.characters.find(x => x.team !== c.team);
    const beforeRival = s.characters.find(x => x.team !== c.team);
    const flag = flagPosition(s);
    const destination = stepAfter(c, events);
    const moved = !ep.samePosition(c.position, destination);
    const progress = moved && flag ? (s.flag.status === 'carried' && s.flag.carrierId === c.id
      ? home(c) - home(c, destination)
      : geometry.distance(c.position, flag, c.team) - geometry.distance(destination, flag, c.team)) : 0;
    const carrier = node.flag.status === 'carried' ? node.flag.carrierId : null;
    const value = 100 * (node.scores[c.team] - s.scores[c.team] - node.scores[rival.team] + s.scores[rival.team]) +
      16 * (carrier === c.id ? 1 : carrier === rival.id ? -1 : 0) +
      5 * (next.hp - c.hp) - 4 * (rival.hp - beforeRival.hp) + 2 * progress -
      Number(Boolean(next.moveShootCooling)) + (moved ? 0.25 : 0);
    return { value, hit: events.some(e => e.type === 'damaged' && e.byId === c.id),
      safeMove: moved && next.hp >= c.hp && !events.some(e => e.type === 'flagDropped' && e.characterId === c.id) };
  }

  while (!s.result) {
    const actions = {};
    const r = s.round + 1;
    const flagBefore = s.flag;
    const carrier = flagBefore.status === 'carried' ? s.characters.find(c => c.id === flagBefore.carrierId) : null;
    const [left, right] = s.characters;
    const both = left.position && right.position;
    if (both && man(left.position, right.position) <= 3) near++;
    else if (near) { m.near.push(near); near = 0; }
    const all = s.characters.map(candidates);
    if (both && s.round % 10 === 0) {
      const matrix = all[0].map(A1 => all[1].map(B1 => engine.resolveRound(s, { A1, B1 }, config)));
      for (const [i, c] of s.characters.entries()) {
        const actionRows = all[i].map((action, j) => ({
          action,
          table: all[1 - i].map((_, k) => {
            const out = i === 0 ? matrix[j][k] : matrix[k][j];
            return evaluateBranch(out.state, out.events, c);
          }),
        }));
        const distinct = new Map();
        for (const row of actionRows) {
          const key = JSON.stringify(row.table.map(x => x.value));
          if (!distinct.has(key)) distinct.set(key, []);
          distinct.get(key).push(row);
        }
        const groups = [...distinct.values()].map(rows => rows[0]);
        const effective = groups.filter(row => !groups.some(other =>
          other.table.every((x, k) => x.value >= row.table[k].value) && other.table.some((x, k) => x.value > row.table[k].value)));
        m.choices.sample++;
        m.choices.effective += effective.length;
        m.choices.forced += Number(effective.length === 1);
        m.choices.onlyWait += Number(effective.length === 1 && effective[0].action.type === 'stay' &&
          distinct.get(JSON.stringify(effective[0].table.map(x => x.value))).length === 1);
        m.choices.predictedShots += actionRows.filter(row => ['shoot', 'moveShoot'].includes(row.action.type) && row.table.some(x => x.hit)).length;
        if (c.hp === 1) {
          m.choices.lowHp++;
          m.choices.lowHpEscape += Number(actionRows.some(row => row.table.every(x => x.safeMove)));
        }
      }
    }
    for (const [i, c] of s.characters.entries()) {
      if (!c.position) continue;
      if (geometry.next[geometry.key(c.position)].filter((_, d) => geometry.canMove(c.position, d, c.team)).length <= 2) m.narrow++;
      const view = engine.getCharacterView(s, c.id);
      assert(!('seed' in view.state || 'rngState' in view.state));
      const startTime = performance.now();
      actions[c.id] = bots[i](view);
      const elapsed = performance.now() - startTime;
      const t = m.timing[c.team];
      t.n++; t.ms += elapsed; t.max = Math.max(t.max, elapsed);
      t.candidates += v === 'EP' || v === 'G' ? epCandidates(s, c, geometry, config).length :
        v === 'W' ? wCandidates(s, c, geometry, config).length : all[i].length;
      increment(m.actions, actions[c.id].type);
    }
    const { state: n, events } = engine.resolveRound(s, actions, config);
    hash.update(JSON.stringify([actions, events, n]));
    if (records) records.push({ r, actions, events, state: n });
    const score = events.find(e => e.type === 'scored');
    const picks = events.find(e => e.type === 'flagPickedUp');
    const shots = events.filter(e => e.type === 'shot');
    const hurt = events.filter(e => e.type === 'damaged');
    if (score || events.some(e => e.type === 'knockedDown')) { if (quiet) m.quiet.push(quiet); quiet = 0; } else quiet++;
    if (carrier) {
      const defender = s.characters.find(c => c.id !== carrier.id);
      const next = stepAfter(carrier, events);
      const progress = all[s.characters.indexOf(carrier)].filter(action => action.type === 'move' &&
        home(carrier, engine.step(carrier.position, action.direction)) < home(carrier));
      const replies = all[s.characters.indexOf(defender)];
      const safe = progress.filter(action => replies.every(reply => {
        const out = engine.resolveRound(s, { [carrier.id]: action, [defender.id]: reply }, config);
        return out.events.some(e => e.type === 'moved' && e.characterId === carrier.id) &&
          !out.events.some(e => e.type === 'flagDropped' && e.characterId === carrier.id);
      })).length;
      m.carry++; m.safeForward += safe;
      m.stalled += Number(home(carrier, next) >= home(carrier));
      m.robustCovered += Number(progress.length > 0 && safe === 0);
      if (progress.length && defender.position && !carrier.invulnerableRoundsLeft &&
          !defender.overheated && !defender.moveShootCooling) {
        const rays = geometry.shotsFor(engine.shootRangeOf(defender, config))[geometry.key(defender.position)];
        m.covered += Number(progress.every(action => {
          const to = engine.step(carrier.position, action.direction);
          return home(carrier, to) > 0 && rays[geometry.key(to)] >= 0;
        }));
      }
      m.intercepts += Number(events.some(e => e.type === 'flagDropped' && e.characterId === carrier.id && e.reason !== 'dropped'));
    }
    for (const c of s.characters) {
      const act = actions[c.id];
      const shot = shots.find(e => e.shooterId === c.id);
      if (!act) continue;
      if (shot) increment(m.intent, 'attack');
      if (carrier && carrier.id !== c.id && carrier.position && stepAfter(c, events) &&
          man(stepAfter(c, events), carrier.position) < man(c.position, carrier.position)) increment(m.intent, 'chase');
      if (shots.some(e => e.dodgedId === c.id)) increment(m.intent, 'dodge');
      if (picks?.characterId === c.id || (flagBefore.status === 'onGround' && ep.samePosition(engine.step(c.position, act.moveDirection ?? act.direction ?? 'up'), flagBefore.position) && ['move', 'moveShoot'].includes(act.type))) increment(m.intent, 'pickup');
      if (c.moveShootCooling) {
        m.cool++;
        m.coolDamage += Number(hurt.some(e => e.characterId === c.id));
        m.coolFlagLoss += Number(events.some(e => e.type === 'flagDropped' && e.characterId === c.id && e.reason !== 'dropped'));
        const flag = flagPosition(s);
        const rival = s.characters.find(x => x.team !== c.team);
        if (flag && rival.position) {
          const margin = (mine, theirs) => geometry.distance(theirs, flag, rival.team) - geometry.distance(mine, flag, c.team);
          m.coolPositionLoss += Number(margin(stepAfter(c, events), stepAfter(rival, events)) < margin(c.position, rival.position));
        }
      }
      if (act.type === 'moveShoot') {
        if (!shot) increment(m.cancelled, events.find(e => e.type === 'moveBlocked' && e.characterId === c.id)?.reason ??
          (picks?.characterId === c.id ? 'pickup' : 'invalid'));
        else {
          m.moveShootChains += Number(lastMoveShot.get(c.id) === r - 2);
          lastMoveShot.set(c.id, r);
          if (hurt.some(e => e.byId === c.id)) {
            const rival = s.characters.find(x => x.team !== c.team);
            const normal = ep.SHOT_DIRECTIONS.some(direction => engine.resolveRound(s, {
              ...actions, [c.id]: { type: 'shoot', direction },
            }, config).events.some(e => e.type === 'damaged' && e.byId === c.id && e.characterId === rival.id));
            m.extraHits += Number(!normal);
          }
        }
      }
    }
    for (const e of events) {
      if (e.type === 'shot') {
        const tally = m.shots[e.moveShoot ? 'moveShoot' : 'shoot'];
        tally.n++; tally.hit += Number(Boolean(e.hitId));
        tally.damage += hurt.filter(d => d.byId === e.shooterId).reduce((sum, d) => sum + d.damage, 0);
      }
      if (e.type === 'moveBlocked') {
        if (bodyBlocks.includes(e.reason)) m.body++; else m.terrain++;
      }
      if (e.type === 'invalidAction') m.invalid++;
      if (e.type === 'flagAppeared') { cycle = { r, position: e.position, first: null, final: null }; m.flags.push(cycle); }
      if (e.type === 'flagPickedUp') {
        if (previousRole && previousRole !== e.characterId) m.roles++;
        previousRole = e.characterId;
        if (cycle && !cycle.first) {
          cycle.first = { id: e.characterId, r, immediateLoss: events.some(x => x.type === 'flagDropped' && x.characterId === e.characterId),
            hp: s.characters.find(c => c.id === e.characterId).hp };
          m.firstPickups.push(cycle.first);
        }
      }
      if (e.type === 'flagRerolled' || e.type === 'scored') {
        if (cycle) cycle.final = e.type === 'scored' ? e.characterId : 'reroll';
        previousRole = null; cycle = null;
      }
      if (e.type === 'scored') {
        m.points.push({ r, team: e.team });
        const { A, B } = e.scores;
        if (A !== B) m.milestones[[Math.max(A, B), Math.min(A, B)].join(':')] ??= A > B ? 'A' : 'B';
      }
    }
    const fingerprint = JSON.stringify(compact(n));
    m.repeats += Number(seen.has(fingerprint)); seen.add(fingerprint);
    if (n.map.walls.length !== s.map.walls.length) geometry = createGeometry(n.map, config.shootRange);
    s = n;
  }
  if (quiet) m.quiet.push(quiet);
  if (near) m.near.push(near);
  assert.equal(m.invalid + m.terrain, 0, [v, seed, a, b].join('/'));
  return { row: { ...m, rounds: s.round, scores: s.scores, knockdowns: s.knockdowns, ...s.result, hash: hash.digest('hex') }, records };
}
