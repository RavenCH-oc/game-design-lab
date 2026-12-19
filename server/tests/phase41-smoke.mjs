import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout } from 'node:timers/promises';
import { readFileSync, unlinkSync } from 'node:fs';
import WebSocket from 'ws';

const port = 31452;
const address = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['server/main.ts', '--research-rules'], { env: { ...process.env, PORT: String(port) },
  stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
const clients = [];
const files = [];
const action = { type: 'action', round: 1, action: { type: 'moveShoot', moveDirection: 'right', shootDirection: 'up' } };
const playing = (m, round) => m.type === 'room' && m.room.phase === 'playing' && m.room.game.round === round;

async function connect() {
  const socket = new WebSocket(address.replace('http:', 'ws:') + '/ws');
  const inbox = [];
  clients.push(socket);
  socket.on('message', data => inbox.push(JSON.parse(data)));
  await once(socket, 'open');
  return {
    send: data => socket.send(JSON.stringify(data)),
    close: () => socket.terminate(),
    async take(predicate) {
      const test = typeof predicate === 'string' ? m => m.type === predicate : predicate;
      for (let i = 0; i < 400; i++) {
        const index = inbox.findIndex(test);
        if (index >= 0) return inbox.splice(index, 1)[0];
        await setTimeout(20);
      }
      throw new Error('等待房間訊息逾時');
    },
  };
}

async function verifyReplay(replay) {
  const file = 'playtest-replays/' + replay.id + '.json';
  files.push(file);
  assert.equal(replay.version, 'ctf-v0.8-playtest-4');
  assert.equal(replay.rounds.length, 1);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), replay);
  const cli = spawn(process.execPath, ['server/replayCli.ts', file], { stdio: 'ignore', windowsHide: true });
  assert.equal((await once(cli, 'exit'))[0], 0);
}

try {
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(([code]) => { throw new Error('伺服器提前結束 ' + code); }),
  ]);
  const page = await fetch(address);
  assert(page.ok && (await page.text()).includes('真人試玩'));
  for (const rules of ['MC1', 'MC2', 'MC3']) {
    const a = await connect(), b = await connect();
    a.send({ type: 'createRoom', nickname: '試玩甲', opponent: { kind: 'friend' }, rules, seed: 42 });
    const { roomCode } = await a.take('joined');
    b.send({ type: 'joinRoom', nickname: '試玩乙', roomCode });
    const { room: initial } = await a.take(m => playing(m, 0));
    await b.take(m => playing(m, 0));
    assert.equal(initial.rules, rules);
    if (rules === 'MC1') assert.equal(initial.game.collisionPriority, undefined);
    else assert(['A', 'B'].includes(initial.game.collisionPriority));
    a.send(action);
    const ready = await b.take(m => playing(m, 0) && m.room.opponentReady);
    assert(!Object.hasOwn(ready.room, 'opponentAction'));
    b.send({ type: 'action', round: 1, action: { type: 'stay' } });
    const after = await a.take(m => playing(m, 1));
    assert(after.events.some(e => e.type === 'shot' && e.moveShoot && e.range === 1));
    assert.equal(after.room.game.collisionPriority, initial.game.collisionPriority);
    b.close();
    a.close();
    for (const botId of ['codex', 'attacker', 'runner', 'random']) {
      const solo = await connect();
      solo.send({ type: 'createRoom', nickname: '試玩甲', opponent: { kind: 'ai', botId }, rules, seed: 42 });
      await solo.take(m => playing(m, 0));
      solo.send(action);
      const { events } = await solo.take(m => playing(m, 1));
      assert(!events.some(e => e.type === 'invalidAction'));
      solo.close();
    }
  }
  for (const [scenario, priority] of [['041-shot', undefined], ['041-off-flag', 'A'], ['041-counter', 'B']]) {
    const player = await connect();
    player.send({ type: 'startScenario', nickname: '試玩甲', scenario });
    const start = await player.take(m => playing(m, 0));
    assert.equal(start.room.game.collisionPriority, priority);
    assert.equal(start.room.yourTeam, 'A');
    player.send(scenario === '041-counter' ? { ...action, action: { type: 'shoot', direction: 'right' } } : action);
    await player.take(m => playing(m, 1));
    player.send({ type: 'stopScenario' });
    await verifyReplay((await player.take('replay')).replay);
    player.close();
  }
  console.log('三種 MC 真人配對、12 個 AI 開房、3 份 v4 匯出重播及固定局面通過');
} finally {
  for (const client of clients) client.terminate();
  if (server.exitCode === null) {
    const exited = once(server, 'exit');
    server.kill();
    await exited;
  }
  for (const file of files) unlinkSync(file);
}
