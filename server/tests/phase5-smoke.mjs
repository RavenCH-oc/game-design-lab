import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout } from 'node:timers/promises';
import { readFileSync, unlinkSync } from 'node:fs';
import WebSocket from 'ws';

const port = 31455;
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
  assert.equal(replay.version, 'ctf-v0.8-playtest-5');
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
  for (const [rules,scenario] of [['GF','five-trade'],['GMF','five-stack']]) {
    const a=await connect(), b=await connect();
    a.send({type:'createRoom',nickname:'試玩甲',opponent:{kind:'friend'},rules,seed:750501});
    const {roomCode,token}=await a.take('joined');
    b.send({type:'joinRoom',nickname:'試玩乙',roomCode});
    const initial=(await a.take(m=>playing(m,0))).room.game;
    assert(!/rng|seed/i.test(JSON.stringify(initial)));
    a.close();
    const again=await connect();
    again.send({type:'resume',token,sameTab:true});
    assert.deepEqual((await again.take(m=>playing(m,0))).room.game,initial);
    again.send(rules==='GMF'?action:{...action,action:{type:'stay'}});
    b.send({...action,action:{type:'stay'}});
    const turn=await again.take(m=>playing(m,1));
    assert.equal(turn.room.game.second.flag.roundsLeft,6);
    assert.equal(turn.events.some(e=>e.type==='shot'&&e.moveShoot),rules==='GMF');
    b.close();again.close();
    const player=await connect();
    player.send({type:'startScenario',nickname:'測試甲',scenario});
    const start=await player.take(m=>playing(m,19));
    player.send({type:'action',round:20,action:rules==='GF'?{type:'move',direction:'left'}:action.action});
    if(rules==='GF'){
      const end=await player.take(m=>m.type==='room' && m.room.phase==='finished');
      assert.deepEqual(end.room.game.scores,{A:3,B:2});
      player.send({type:'exportReplay'});
    }else{
      const after=await player.take(m=>playing(m,20));
      assert.deepEqual(after.events.filter(e=>e.flagId).map(e=>[e.type,e.flagId]),[['flagPickedUp','F1'],['flagDropped','F1']]);
      assert.deepEqual(after.events.filter(e=>e.type==='shot').map(e=>e.shooterId),['B1']);
      player.send({type:'stopScenario'});
    }
    await verifyReplay((await player.take('replay')).replay);
    if(rules==='GF'){
      player.send({type:'rematch'});
      assert.deepEqual((await player.take(m=>playing(m,19))).room.game,start.room.game);
    }
    player.close();
  }
  console.log('GF、GMF 真人配對、重連、重賽、移射、v5 逐回核對通過');
} finally {
  for (const client of clients) client.terminate();
  if (server.exitCode === null) {
    const exited = once(server, 'exit');
    server.kill();
    await exited;
  }
  for (const file of files) unlinkSync(file);
}
