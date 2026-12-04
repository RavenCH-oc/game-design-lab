import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import WebSocket from 'ws';

const address = 'http://127.0.0.1:3001';
const server = spawn(process.execPath, ['server/main.ts'], {
  env: { ...process.env, PORT: '3001' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const clients = [];
function connect() {
  const socket = new WebSocket(address.replace('http:', 'ws:') + '/ws');
  clients.push(socket);
  const inbox = [];
  let signal;
  socket.on('message', raw => {
    inbox.push(JSON.parse(raw));
    signal?.();
  });
  return {
    send: data => socket.send(JSON.stringify(data)),
    async take(test) {
      const timeout = AbortSignal.timeout(8000);
      while (!timeout.aborted) {
        const index = inbox.findIndex(test);
        if (index >= 0) return inbox.splice(index, 1)[0];
        await new Promise((resolve, reject) => {
          signal = () => { timeout.removeEventListener('abort', stop); resolve(); };
          const stop = () => reject(new Error('等待伺服器回覆超時'));
          timeout.addEventListener('abort', stop, { once: true });
        });
      }
      throw new Error('等待伺服器回覆超時');
    },
  };
}
const message = type => entry => entry.type === type;
const room = (phase, round) => entry => entry.type === 'room' && entry.room.phase === phase && (round === undefined || entry.room.game.round === round);
const action = (client, round, chosen) => client.send({ type: 'action', round, action: chosen });

try {
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(([code]) => { throw Error('伺服器提前結束 ' + code); }),
  ]);
  const page = await fetch(address);
  assert(page.ok && (await page.text()).includes('真人試玩'));
  const checks = await Promise.all(['A', 'CP', 'EP', 'W', 'T', 'TW'].flatMap(rules =>
    ['friend', 'attacker', 'codex', 'runner', 'random'].map(async opponent => {
      const diagonal = !['A', 'CP'].includes(rules);
      const a = connect();
      assert((await a.take(message('botList'))).bots.some(bot => bot.id === 'codex'));
      a.send({ type: 'createRoom', nickname: '測試甲', rules, seed: 42,
        opponent: opponent === 'friend' ? { kind: 'friend' } : { kind: 'ai', botId: opponent } });
      const { roomCode } = await a.take(message('joined'));
      let b;
      if (opponent === 'friend') {
        b = connect();
        await b.take(message('botList'));
        b.send({ type: 'joinRoom', nickname: '測試乙', roomCode });
      }
      const start = (await a.take(room('playing', 0))).room;
      assert.equal(start.rules, rules);
      assert.equal(start.seed, null);
      if (b) await b.take(room('playing', 0));
      if (!diagonal) {
        action(a, 1, { type: 'shoot', direction: 'downRight' });
        await a.take(message('error'));
      }
      action(a, 1, { type: 'throwFlag', direction: 'right' });
      await a.take(message('error'));
      action(a, 1, { type: 'shoot', direction: diagonal ? 'downRight' : 'right' });
      if (b) action(b, 1, { type: 'stay' });
      const {events} = await a.take(room('playing', 1));
      assert.equal(events.find(e => e.type === 'shot' && e.shooterId === 'A1')?.range, diagonal ? 1 : rules === 'A' ? 3 : 2);
      assert(!events.some(e => e.type === 'invalidAction'));
      if (!b) {
        return [rules, opponent, 'AI 動作已結算'];
      }
      for (let round = 2; round <= 250; round++) {
        action(a, round, { type: 'stay' });
        action(b, round, { type: 'stay' });
        await a.take(room(round === 250 ? 'finished' : 'playing', round));
      }
      a.send({ type: 'exportReplay' });
      const { replay } = await a.take(message('replay'));
      assert.equal(replay.rules, rules);
      assert.equal(replay.seed, 42);
      assert.equal(replay.rounds.length, 250);
      assert.equal(replay.result.reason, 'draw');
      assert.equal(replay.roundCount, 250);
      assert.equal(replay.summary.shots, 1);
      assert.equal(replay.rounds.at(-1).state.round, 250);
      assert(!JSON.stringify(replay).includes('rngState'));
      const file = 'playtest-replays/' + replay.id + '.json';
      assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), replay);
      const cli = spawn(process.execPath, ['server/replayCli.ts', file, '1'], { stdio: 'ignore' });
      assert.equal((await once(cli, 'exit'))[0], 0);
      return [rules, opponent, '250 回合、匯出及重播完成'];
    })));
  console.table(checks);
} finally {
  clients.forEach(socket => socket.close());
  server.kill();
}
