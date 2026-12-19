import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout } from 'node:timers/promises';
import WebSocket from 'ws';
import { createMoveShootInput } from '../../web/src/moveShootInput.ts';

const port = 31453;
const server = spawn(process.execPath, ['server/main.ts', '--research-rules'], {
  env: { ...process.env, PORT: String(port) }, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'],
});
const clients = [];
const frame = (msg, round) => msg.type === 'room' && msg.room.phase === 'playing' && msg.room.game.round === round;

async function connect() {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  clients.push(socket);
  const inbox = [];
  socket.on('message', raw => inbox.push(JSON.parse(raw)));
  await once(socket, 'open');
  return {
    send: message => socket.send(JSON.stringify(message)),
    async take(predicate) {
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        const index = inbox.findIndex(predicate);
        if (index >= 0) return inbox.splice(index, 1)[0];
        await setTimeout(15);
      }
      throw new Error('等待試玩房間訊息逾時');
    },
  };
}

try {
  await Promise.race([once(server.stdout, 'data'),
    once(server, 'exit').then(([code]) => { throw new Error('伺服器提前結束 ' + code); })]);
  const page = await fetch(`http://127.0.0.1:${port}/`);
  assert(page.ok && (await page.text()).includes('Shift＋WASD'));
  const a = await connect(), b = await connect();
  a.send({ type: 'createRoom', nickname: '測試甲', opponent: { kind: 'friend' }, rules: 'M', seed: 42 });
  const { roomCode } = await a.take(m => m.type === 'joined');
  b.send({ type: 'joinRoom', nickname: '測試乙', roomCode });
  let { room } = await a.take(m => frame(m, 0));
  await b.take(m => frame(m, 0));
  const send = (client, action) => client.send({ type: 'action', round: room.game.round + 1, action });
  const sent = [];
  const input = createMoveShootInput(() => {
    const me = room.game.characters.find(c => c.id === room.yourCharacterId);
    return { position: me.position, team: me.team, map: room.game.map, blocked: me.moveShootCooling ? '冷卻' : null, expired: false };
  }, () => {}, action => { sent.push(action); send(a, action); });

  input.key('d', true);
  assert.equal(sent.length, 0);
  send(a, { type: 'stay' });
  await a.take(m => frame(m, 0) && m.room.yourAction?.type === 'stay');
  input.key('ArrowUp', false);
  const original = { type: 'moveShoot', moveDirection: 'right', shootDirection: 'up' };
  assert.deepEqual(sent, [original]);
  await a.take(m => frame(m, 0) && m.room.yourAction?.type === 'moveShoot');
  const ready = await b.take(m => frame(m, 0) && m.room.opponentReady);
  assert.equal(ready.room.yourAction, null);
  assert(!Object.hasOwn(ready.room, 'opponentAction'));
  send(b, { type: 'stay' });
  const first = await a.take(m => frame(m, 1));
  room = first.room;
  assert(first.events.some(e => e.type === 'shot' && e.moveShoot && e.direction === 'up'));
  assert(room.game.characters[0].moveShootCooling);
  assert(input.key('d', true));
  assert(!input.active);
  assert.equal(sent.length, 1);
  send(a, { type: 'stay' });
  send(b, { type: 'stay' });
  ({ room } = await a.take(m => frame(m, 2)));
  assert(input.rightClick({ x: 1, y: 4 }));
  send(b, { type: 'stay' });
  const timed = await a.take(m => frame(m, 3));
  assert.equal(sent.length, 1);
  assert.deepEqual(timed.room.game.characters[0].position, { x: 1, y: 5 });
  assert(!timed.events.some(e => ['moved', 'shot'].includes(e.type)));
  input.clear();
  assert(!input.active);
  console.log('3 回合真人短測通過：完整 payload、替換、雙方提早送出、冷卻、預覽逾時');
} finally {
  for (const socket of clients) socket.terminate();
  if (server.exitCode === null) {
    const exit = once(server, 'exit');
    server.kill();
    await exit;
  }
}
