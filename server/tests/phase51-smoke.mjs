import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout } from 'node:timers/promises';
import { readFileSync, unlinkSync } from 'node:fs';
import WebSocket from 'ws';

const port = 31457;
const address = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['server/main.ts'], { env: { ...process.env, PORT: String(port) },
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
  assert.equal(replay.version, 'ctf-v0.8-playtest-6');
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
  assert(page.ok);
  const html = await page.text();
  assert(html.includes('移動射擊'));
  assert(!/rules-input|rules-note|throw-button|collision-priority/.test(html));
  const old = await connect();
  old.send({type:'createRoom',nickname:'測試甲',opponent:{kind:'friend'},rules:'W'});
  assert.match((await old.take('error')).message, /GS/);
  old.send({type:'startScenario',nickname:'測試甲',scenario:'04-chase'});
  assert.match((await old.take('error')).message, /GS/);
  old.send({type:'createRoom',nickname:'測試甲',opponent:{kind:'ai',botId:'codex'}});
  await old.take('error');
  old.close();
  const a=await connect(),b=await connect();
  a.send({type:'createRoom',nickname:'試玩甲',opponent:{kind:'friend'},roundSeconds:7,seed:750501});
  const {roomCode}=await a.take('joined');
  b.send({type:'joinRoom',nickname:'試玩乙',roomCode});
  const initial = (await a.take(m=>playing(m,0))).room;
  assert.equal(initial.rules, 'GS');
  assert.equal(initial.roundTotalMs, 7000);
  assert.equal(initial.seed, null);
  assert(!('rngState' in initial.game));
  a.send(action);
  b.send({...action,action:{type:'stay'}});
  assert((await a.take(m=>playing(m,1))).events.some(e=>e.type==='shot'&&e.moveShoot));
  a.close();b.close();
  const levels = ['easy','normal','hard','master'];
  const aiClients = await Promise.all(levels.map(async botId => {
    const player = await connect();
    const list = (await player.take('botList')).bots;
    assert.deepEqual(list.map(bot => bot.id), levels);
    assert.deepEqual(list.map(bot => bot.name), ['簡單','普通','困難','大師']);
    player.send({type:'createRoom',nickname:'測試甲',opponent:{kind:'ai',botId},seed:750501});
    return player;
  }));
  await Promise.all(aiClients.map(async player => {
    const start = (await player.take(m=>playing(m,0))).room;
    assert.equal(start.rules, 'GS');
    assert.equal(start.roundTotalMs, 4000);
    assert.deepEqual(start.game, initial.game);
    player.send(action);
    const after = await player.take(m=>playing(m,1));
    assert(!after.events.some(e=>e.type==='invalidAction'));
    player.close();
  }));
  for(const scenario of ['steal-line','steal-chase','steal-risk']){
    const player=await connect();
    player.send({type:'startScenario',nickname:'測試甲',scenario});
    const start=await player.take(m=>playing(m,19));
    player.send({type:'action',round:20,action:{type:scenario==='steal-risk'?'move':'shoot',direction:'right'}});
    if(scenario==='steal-line'){
      await player.take(m=>m.type==='room' && m.room.phase==='finished');
      player.send({type:'exportReplay'});
    }else{
      const after=await player.take(m=>playing(m,20));
      assert.equal(after.room.game.flag.carrierId,scenario==='steal-chase'?'A1':'B1');
      player.send({type:'stopScenario'});
    }
    await verifyReplay((await player.take('replay')).replay);
    if(scenario==='steal-line'){
      player.send({type:'rematch'});
      assert.deepEqual((await player.take(m=>playing(m,19))).room.game,start.room.game);
    }
    player.close();
  }
  console.log('GS 預設、真人配對、四檔 AI、移射、固定局面、重賽及 v6 通過');
} finally {
  for (const client of clients) client.terminate();
  if (server.exitCode === null) {
    const exited = once(server, 'exit');
    server.kill();
    await exited;
  }
  for (const file of files) unlinkSync(file);
}
