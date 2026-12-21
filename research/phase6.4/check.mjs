import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {engineFor} from '../../games/ctf/playtest/engine.ts';
import {roomConfig} from '../../games/ctf/playtest/rules.ts';
import {scenarioOpening} from '../../server/scenarios.ts';

// 從記憶體載入，不提供任何相對路徑或外部套件。
const rc=await import('data:text/javascript;base64,'+readFileSync('dist/ctf-v1.0/index.mjs').toString('base64'));
const engine=engineFor('GS'), config=roomConfig('GS');
assert.deepEqual(rc.getConfig(),config);
let n=0;
function compare(s,actions){
  const before=structuredClone(s);
  const out=rc.resolveRound(s,actions);
  assert.deepEqual(s,before);
  assert.deepEqual(out,engine.resolveRound(before,actions,config));
  return out;
}
const dir='research/phase5.1/replays/';
for(const name of readdirSync(dir).filter(x=>x.endsWith('.json'))){
  const r=JSON.parse(readFileSync(dir+name));
  let s=rc.createInitialState(r.seed);
  assert.deepEqual(s,engine.createInitialState(config,r.seed));
  for(const f of r.rounds){
    const out=compare(s,f.actions);
    assert.deepEqual(out.events,f.events);
    s=out.state;
    assert.deepEqual(rc.toPublicState(s),f.state);
    n++;
  }
  assert.deepEqual(rc.verifyReplay(r),rc.toPublicState(s));
  r.rounds[0].events.push({type:'stay'});
  assert.throws(()=>rc.verifyReplay(r));
}
assert.equal(n,284);
const s=scenarioOpening('steal-chase'), shot={type:'shoot',direction:'right'};
const view=rc.getCharacterView(s,'B1');
assert(!('seed' in view.state || 'rngState' in view.state));
assert(!rc.legalActions(view.state,'B1').some(a=>['shoot','moveShoot'].includes(a.type)));
for(const kind of ['easy','normal','hard','master','codex','attacker','runner','random']){
  const a=rc.createBot(kind,'B1')(view);
  assert.deepEqual(a,engine.createBot(kind,s.seed,'B1',config)(view));
  assert(rc.legalActions(view.state,'B1').some(x=>JSON.stringify(x)===JSON.stringify(a)));
}
const masterA=rc.createBot('master','A1',157), masterB=rc.createBot('master','A1',157);
let duel=rc.createInitialState(861703);
const opponent=rc.createBot('normal','B1');
while(!duel.result){
  const actions={};
  if(duel.characters[0].position){
    actions.A1=masterA(rc.getCharacterView(duel,'A1'));
    assert.deepEqual(actions.A1,masterB(rc.getCharacterView(duel,'A1')));
  }
  if(duel.characters[1].position)actions.B1=opponent(rc.getCharacterView(duel,'B1'));
  const result=compare(duel,actions);
  assert(!result.events.some(e=>e.type==='invalidAction'));
  duel=result.state;
}
for(const a of [shot,{type:'moveShoot',moveDirection:'right',shootDirection:'right'}])
  assert(compare(s,{B1:a}).events.some(x=>x.type==='invalidAction'));
assert.equal(compare(s,{B1:{type:'dropFlag'}}).state.flag.status,'onGround');
assert.equal(compare(scenarioOpening('steal-line'),{A1:shot,B1:{type:'move',direction:'right'}}).state.result.winner,'B');
s.characters[1].hp=1;
let down=compare(s,{A1:shot}).state;
assert.equal(down.flag.carrierId,'A1');
for(let i=0;i<2;i++)down=compare(down,{}).state;
assert.equal(down.characters[1].invulnerableRoundsLeft,2);
s.characters[1].invulnerableRoundsLeft=1;
assert.equal(compare(s,{A1:shot}).state.flag.carrierId,'B1');
console.log('GS RC 正式入口、四檔 AI 與歷史策略、284 回合與固定局面驗證通過');
