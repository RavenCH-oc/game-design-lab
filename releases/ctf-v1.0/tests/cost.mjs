// 交付規模量測，不進正式模組。node --expose-gc releases/ctf-v1.0/tests/cost.mjs
import * as gs from '../../../games/ctf/official/index.ts';

const levels = gs.difficulties.map(bot => bot.id);
function room(seed, a, b) {
  return { state: gs.createInitialState(seed), names: [a, b],
    bots: [gs.createBot(a, 'A1'), gs.createBot(b, 'B1')] };
}

function step(game, times) {
  const actions = {};
  for (const [i, c] of game.state.characters.entries()) {
    if (!c.position) continue;
    const view = gs.getCharacterView(game.state, c.id);
    const start = performance.now();
    actions[c.id] = game.bots[i](view);
    const elapsed = performance.now() - start;
    if (times) times[game.names[i]].push(elapsed);
  }
  game.state = gs.resolveRound(game.state, actions).state;
}

function memory() {
  global.gc();
  const { heapUsed, arrayBuffers, rss } = process.memoryUsage();
  return { live: (heapUsed + arrayBuffers) / 1048576, rss: rss / 1048576 };
}

function batch() {
  const rooms = Array.from({ length: 32 }, (_, i) => room(893001 + i, 'master', 'normal'));
  for (let r = 0; r < 12; r++) for (const game of rooms) step(game);
  const snapshot = memory();
  // 使用快照之後仍可達的房間，避免提早被回收。
  if (!rooms.every(game => game.state.round === 12)) throw Error('局面未完成');
  return snapshot;
}

const times = Object.fromEntries(levels.map(k => [k, []]));
const rounds = [];
for (const seed of [42, 0, 861703, 890001, 891072, 892003, 892017, 892111, 4294967295]) {
  for (const a of levels) for (const b of levels) {
    const game = room(seed, a, b);
    while (!game.state.result) step(game, seed === 42 ? null : times);
    if (seed !== 42) rounds.push(game.state.round);
  }
}
const percentile = (sorted, p) => +sorted[Math.ceil(p * sorted.length) - 1].toFixed(3);
for (const [kind, t] of Object.entries(times)) {
  t.sort((a, b) => a - b);
  console.log(kind, t.length, [0.5, 0.95, 0.99, 1].map(p => percentile(t, p)));
}
rounds.sort((a, b) => a - b);
console.log('回合數', [0.25, 0.5, 0.75, 0.95].map(p => percentile(rounds, p)));
console.log('起始 MiB', memory());
for (let i = 0; i < 3; i++) {
  const live = batch();
  console.log('32 局 MiB', live, '釋放後', memory());
}
