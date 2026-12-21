import assert from 'node:assert/strict';
import * as gs from '../../dist/ctf-v1.0/index.mjs';
import { policy, counter } from '../../games/ctf/phase51/variants.ts';
import { STEAL_REPLAY_VERSION } from '../../server/replay.ts';
import { pilot, pilots } from './pilot.ts';
import { search, trials } from './dist/search.ts';
import { master, rivals } from './dist/master.ts';
import { lure } from './lure.ts';
import { trial, variants } from './dist/trials.ts';

const config = gs.getConfig();
const teams = ['A', 'B'];
const version = k => k === 'master' ? 'phase62-1' : ['easy', 'normal', 'hard'].includes(k) ? 'phase61-1' :
  pilots.includes(k) || trials.includes(k) || rivals.includes(k) || k === 'lure' ? 'research-824aec8' :
  variants.includes(k) || k === 'switch' ? 'research-c20' : 'phase51-1';

function make(kind, id) {
  // 保留組的新組合，每次計分後換一種接戰習慣。每段只收到自己的公開視野。
  if (kind === 'switch') {
    let point = -1, current;
    return view => {
      const n = view.state.scores.A + view.state.scores.B;
      if (n !== point) {
        current = make(['duel','secure','tempo'][n % 3],id);
        point = n;
      }
      return current(view);
    };
  }
  if (variants.includes(kind)) return trial(kind,id,config);
  if (kind.startsWith('master@')) return gs.createBot('master',id,Number(kind.split('@')[1]));
  if (kind === 'lure') return lure(id, config);
  if (rivals.includes(kind)) return master(kind, id, config);
  if (trials.includes(kind)) return search(kind, id, config);
  if (pilots.includes(kind)) return pilot(kind, id, config);
  if (kind === 'counter') return counter('GS', id, config);
  if (kind === 'trade' || kind === 'race') return policy(kind, id, config);
  return gs.createBot(kind, id);
}

// 比照 Phase 6.0/6.1。環境才持有種子，計時範圍僅涵蓋決策呼叫。
export function play(seed, a, b, capture = false, training = false, factory = make, botVersion = version) {
  const id = [seed, a, b].join('-');
  let state = gs.createInitialState(seed);
  const initial = gs.toPublicState(state);
  const rounds = [];
  const stats = Object.fromEntries([a, b].map((kind, i) => [teams[i], {
    kind, pickups: 0, steals: 0, converted: 0, retaken: 0, ground: 0, ambushed: 0,
    drops: 0, droppedOnHit: 0, shots: 0, moveShots: 0, blocked: 0, revisits: 0, maxChase: 0, decisionUs: [],
  }]));
  const bots = state.characters.map(c => factory(stats[c.team].kind, c.id));
  const side = id => stats[initial.characters.find(c => c.id === id).team];
  let transfer, exchanges = 0, maxExchanges = 0, multi = 0;
  let scoreless = 0, quiet = 0, inert = 0, maxScoreless = 0, maxQuiet = 0, maxInert = 0;
  const path = new Set();
  while (!state.result) {
    const actions = {};
    for (const [i, c] of state.characters.entries()) {
      if (!c.position) continue;
      const view = gs.getCharacterView(state, c.id);
      const t = performance.now();
      const action = bots[i](view);
      stats[c.team].decisionUs.push(Math.round((performance.now() - t) * 1000));
      assert(action && action.type !== 'throwFlag', id);
      actions[c.id] = action;
    }
    const { state: next, events } = gs.resolveRound(state, actions);
    let pickup;
    for (const [i, e] of events.entries()) {
      assert(e.type !== 'invalidAction', id + ' R' + next.round);
      if (e.type === 'flagAppeared') exchanges = 0;
      if (e.type === 'scored') {
        if (transfer?.id === e.characterId) side(transfer.id).converted++;
        transfer = undefined;
      }
      if (e.type === 'flagDropped') {
        if (e.reason === 'dropped') {
          side(e.characterId).drops++;
          if (events.some(d => d.type === 'damaged' && d.characterId === e.characterId)) side(e.characterId).droppedOnHit++;
          transfer = undefined;
        } else {
          if (transfer && next.round === transfer.round + 1) side(transfer.id).retaken++;
          if (pickup === e.characterId) side(pickup).ambushed++;
          transfer = { id: events[i + 1].characterId, round: next.round };
          side(transfer.id).steals++;
          maxExchanges = Math.max(maxExchanges, ++exchanges);
          if (exchanges === 3) multi++;
        }
      }
      if (e.type === 'flagPickedUp') {
        side(e.characterId).pickups++;
        if (transfer?.round !== next.round) {
          pickup = e.characterId;
          side(pickup).ground++;
        }
      }
      if (e.type === 'moveBlocked') side(e.characterId).blocked++;
      if (e.type === 'shot') {
        side(e.shooterId).shots++;
        if (e.moveShoot) side(e.shooterId).moveShots++;
      }
    }
    scoreless = events.some(e => e.type === 'scored') ? 0 : scoreless + 1;
    quiet = events.some(e => ['scored', 'flagPickedUp', 'damaged'].includes(e.type)) ? 0 : quiet + 1;
    inert = events.some(e => ['moved', 'shot', 'scored', 'flagPickedUp', 'flagDropped'].includes(e.type)) ? 0 : inert + 1;
    maxScoreless = Math.max(maxScoreless, scoreless);
    maxQuiet = Math.max(maxQuiet, quiet);
    maxInert = Math.max(maxInert, inert);
    if (!quiet || next.flag.status !== 'carried') path.clear();
    if (next.flag.status === 'carried') {
      const carrier = next.flag.carrierId;
      // 取得旗幟會重置 quiet。持旗期間無傷害、拾旗或計分的最長連續回合。
      side(carrier).maxChase = Math.max(side(carrier).maxChase,quiet);
      const p = next.characters.find(c => c.id === carrier).position;
      const key = p.y * next.map.width + p.x;
      if (path.has(key) && events.some(e => e.type === 'moved' && e.characterId === carrier)) side(carrier).revisits++;
      path.add(key);
    }
    if (capture) rounds.push({ round: next.round, actions, events, state: gs.toPublicState(next) });
    if (training) rounds.push(actions);
    state = next;
  }
  const { scores, knockdowns, result } = state;
  const row = { id, seed, stats, scores, knockdowns, result, rounds: state.round, maxScoreless, maxQuiet, maxInert, maxExchanges, multi };
  if (training) return { id, seed, actions: rounds };
  if (!capture) return row;
  const replay = {
    id, version: STEAL_REPLAY_VERSION, rules: 'GS', config, seed, map: initial.map, initial, rounds,
    players: Object.fromEntries(teams.map(team => [team, {
      nickname: stats[team].kind, botId: stats[team].kind, botVersion: botVersion(stats[team].kind),
    }])),
    roundCount: state.round, status: 'finished', scores, knockdowns, result,
  };
  assert.deepEqual(gs.verifyReplay(replay), gs.toPublicState(state));
  return { row, replay };
}
