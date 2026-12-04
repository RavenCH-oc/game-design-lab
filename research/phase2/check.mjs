import assert from 'node:assert/strict';
import {readdirSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {rules,play,folder,dirs} from './game.mjs';
import {survey} from './routes.ts';
const api=await rules('E'), {core,config,createGeometry}=api;
const base=core.createInitialState(config,71001);
const empty={...base.map,walls:[]};
const {legalActions,simulatePublic}=await import('./dist/eight/bots/codex/index.ts');
const {shootingDirection}=await import('./dist/eight/bots/pathfinding.ts');
const p={x:5,y:5},geo=createGeometry(empty,2);
let checks=0;
for(const heat of [0,1,2]){
  const seen=new Set();
  for(const d of dirs){
    const diagonal=dirs.indexOf(d)>=4;
    const max=diagonal?1:Math.max(1,2-heat);
    let target=p;
    for(let length=1;length<=3;length++){
      target=core.step(target,d);
      const s=core.createInitialState(config,71001,empty);
      s.characters[0].position=p;s.characters[1].position=target;s.characters[0].stationaryShots=heat;
      const shot=core.resolveRound(s,{A1:{type:'shoot',direction:d}},config).events.find(e=>e.type==='shot');
      const hit=length<=max;assert.equal(shot.range,max);assert.equal(!!shot.hitId,hit);
      assert.equal(geo.shotsFor(Math.max(1,2-heat))[geo.key(p)][geo.key(target)]===dirs.indexOf(d),hit);
      assert.equal(shootingDirection(p,target,empty,Math.max(1,2-heat))===d,hit);
      if(hit){seen.add(geo.key(target));assert(legalActions(s,s.characters[0],geo,config).some(a=>a.type==='shoot'&&a.direction===d));}
      checks++;
    }
  }
  assert.equal(seen.size,heat===0?12:8);
}
const s=core.createInitialState(config,1,empty);
s.characters[0].position=p;s.characters[1].position={x:6,y:6};
const shoot={A1:{type:'shoot',direction:'downRight'}};
s.map.walls=[{x:6,y:5}];assert(core.resolveRound(s,shoot,config).events.some(e=>e.type==='damaged'));
s.map.walls=[{x:6,y:6}];assert(!core.resolveRound(s,shoot,config).events.some(e=>e.type==='damaged'));
s.map.walls=[{x:6,y:5}];s.characters[1].position={x:7,y:5};
assert(!core.resolveRound(s,{A1:{type:'shoot',direction:'right'}},config).events.some(e=>e.type==='damaged'));
s.map.walls=[];s.characters[1].position={x:6,y:6};s.characters[0].stationaryShots=2;
const hot=core.resolveRound(s,shoot,config).state;
assert(hot.characters[0].overheated);
assert(core.resolveRound(hot,shoot,config).events.some(e=>e.type==='invalidAction'));
const reset=core.resolveRound(hot,{A1:{type:'move',direction:'left'}},config).state;
assert.equal(core.shootRangeOf(reset.characters[0],config),2);
assert(!reset.characters[0].overheated);
assert(core.resolveRound(s,{A1:{type:'move',direction:'downRight'}},config).events.some(e=>e.type==='invalidAction'));
s.characters[1].position={x:7,y:5};
assert.equal(core.resolveRound(s,{A1:{type:'move',direction:'right'},B1:{type:'move',direction:'left'}},config).events.filter(e=>e.reason==='sameTarget').length,2);
// 固定對手回家方向。攻擊型預判的是對手下一步斜鄰格，兩個 AI 的候選和核心推演一致。
const forecast=core.createInitialState(config,17,empty);
forecast.characters[0].position={x:4,y:4};forecast.characters[1].position={x:4,y:5};
forecast.flag={status:'carried',carrierId:'B1'};
const {createAttacker}=await import('./dist/eight/bots/attacker.ts');
const attacker=createAttacker(65,{...config,bots:{...config.bots,attackerSkipShootingChance:0,attackerAimAtCurrentChance:0}});
const predicted=attacker(core.getCharacterView(forecast,'A1'));
assert.deepEqual(predicted,{type:'shoot',direction:'downRight'});
assert(legalActions(forecast,forecast.characters[0],geo,config).some(a=>a.type==='shoot'&&a.direction==='downRight'));
const after=simulatePublic(core.getCharacterView(forecast,'A1').state,{A1:predicted,B1:{type:'move',direction:'right'}},config);
assert.equal(after.characters[1].hp,2);
const P=await rules('EP');
const pcore=P.core;
const pocket={...empty,walls:[{x:4,y:0},{x:6,y:0}]};
assert(!survey(pocket).find(c=>c.y===0).allowed);
const corridor={...empty,walls:[]};
for(let y=0;y<11;y++)for(let x=0;x<11;x++)if(y!==5)corridor.walls.push({x,y});
assert.throws(()=>pcore.createInitialState(P.config,1,corridor),/P 不適用/);
const okay=pcore.createInitialState(P.config,1,pocket);
assert(!pcore.flagCandidateCells(okay.map).some(c=>c.y===0));
const hidden=await import('./dist/eightP/bots/codex/index.ts');
let state=okay, last=null;
for(let i=0;i<220;i++){
  if(state.result)state={...state,result:null};
  const out=pcore.resolveRound(state,{},P.config);state=out.state;
  if(out.events.some(e=>e.type==='flagAppeared')){
    const y=state.flag.position.y;assert.notEqual(y,last);last=y;assert(okay.map.safeFlagCells.some(c=>c.y===y));
  }
}
const view=pcore.getCharacterView(okay,'A1').state;
assert(!('seed' in view||'rngState' in view));
view.flag={status:'hidden',roundsLeft:1};assert.equal(hidden.simulatePublic(view,{},P.config).flag.status,'hidden');
for(const c of survey(pocket))for(const team of ['A','B']){
  const [u,v]=c[team].paths;if(!v)continue;
  assert(!u.slice(1,-1).some(n=>v.slice(1,-1).includes(n)));
  for(const path of [u,v]){
    assert.equal(path[0],c.y*11+c.x);assert.equal(path.at(-1)%11,pocket.spawnPoints[team].x);
    for(let i=1;i<path.length;i++)assert.equal(Math.abs(path[i]%11-path[i-1]%11)+Math.abs(Math.floor(path[i]/11)-Math.floor(path[i-1]/11)),1);
  }
}
const oldDir=folder+'../results/';
const old=[];
for(const name of readdirSync(oldDir).filter(f=>/^trace-[ABC]-/.test(f))){
  const [h,...replay]=readFileSync(oldDir+name,'utf8').trim().split('\n').map(JSON.parse);
  const r=play(await rules(h.variant),h.variant,false,h.seed,h.botA,h.botB,null,{replay});
  const split=h.seed<90000?'dev':'validation';
  const reference=readFileSync(oldDir+h.variant+'-'+split+'.jsonl','utf8').trim().split('\n').map(JSON.parse).find(x=>x.seed===h.seed&&x.botA===h.botA&&x.botB===h.botB);
  assert.equal(r.hash,reference.hash);old.push(r);
}
mkdirSync(folder+'raw',{recursive:true});
writeFileSync(folder+'raw/archived-traces.jsonl.gz',gzipSync(old.map(r=>JSON.stringify(r)).join('\n')+'\n'));
console.log('E 射程條件',checks,'P 路線與公開候選、過熱、碰撞、舊重播',old.length,'通過');
