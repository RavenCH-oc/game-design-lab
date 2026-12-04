import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {core,configFor,play,dir} from './game.mjs';
import {createBot} from './dist/bots/index.ts';
import {createGeometry} from './dist/bots/codex/geometry.ts';
import {legalActions} from './dist/bots/codex/index.ts';
import {throwLanding,selectWalls} from './mechanics.ts';
const frames=[];
const p=(x,y)=>({x,y}), move=direction=>({type:'move',direction}), shoot=direction=>({type:'shoot',direction}), toss=direction=>({type:'throwFlag',direction});
const setup=(a,b,walls=[],broken=[],carry=true)=>{
  const state=core.createInitialState(configFor('TW'),42,{width:11,height:11,spawnPoints:{A:p(0,5),B:p(10,5)},walls});
  state.map.breakable=broken;
  state.characters[0].position=a;state.characters[1].position=b;
  state.flag=carry?{status:'carried',carrierId:'A1'}:{status:'onGround',position:p(5,6)};
  return state;
};
function round(name,s,actions,v='TW'){
  const out=core.resolveRound(s,actions,configFor(v));
  frames.push({name,v,state:s,actions,...{after:out.state},events:out.events});
  return out;
}
const seen=(out,t)=>out.events.some(e=>e.type===t);
{
  const s=setup(p(4,5),p(7,5));
  assert.deepEqual(throwLanding(s,p(4,5),'left'),p(2,5));
  const a=round('持旗退投後反擊，第一手被困在敵方射線附近',s,{A1:toss('left'),B1:move('left')});
  assert(seen(a,'flagThrown'));assert.deepEqual(a.state.characters[0].position,p(4,5));
  const b=round('下一手可射擊',a.state,{A1:shoot('right')});
  assert(seen(b,'damaged'));
  assert(!seen(round('等候仍持旗',s,{A1:{type:'stay'},B1:move('left')}),'flagThrown'));
}
{
  const s=setup(p(4,5),p(6,4));
  const out=round('投擲當回合被對手撿起',s,{A1:toss('right'),B1:move('down')});
  assert.equal(out.state.flag.carrierId,'B1');
  assert.equal(round('留旗保持控制',s,{A1:{type:'stay'},B1:move('down')}).state.flag.carrierId,'A1');
}
{
  const s=setup(p(2,4),p(8,8));
  const thrown=round('丟到得分排不計分',s,{A1:toss('left')});
  assert.equal(thrown.state.scores.A,0);
  const a=round('重撿得分前還需兩步之一',thrown.state,{A1:move('left')});
  assert.equal(round('重撿得分',a.state,{A1:move('left')}).state.scores.A,1);
  const walking=round('正常走路送旗第一步',s,{A1:move('left')});
  assert.equal(round('正常走路較快',walking.state,{A1:move('left')}).state.scores.A,1);
}
{
  for(const [name,a,b,w,bw,d,expected] of [
    ['固定牆',p(4,5),p(8,8),[p(6,5)],[],'right',p(5,5)],
    ['可破壞牆',p(4,5),p(8,8),[p(6,5)],[p(6,5)],'right',p(5,5)],
    ['角色動前格',p(4,5),p(6,5),[],[],'right',p(5,5)],
    ['地圖邊界',p(1,4),p(8,8),[],[],'left',p(0,4)],
    ['出生點',p(2,5),p(8,8),[],[],'left',p(1,5)]
  ]){
    const s=setup(a,b,w,bw);
    const out=round(name,s,{A1:toss(d),B1:move('up')});
    assert.deepEqual(out.events.find(e=>e.type==='flagThrown').position,expected);
  }
  const s=setup(p(1,5),p(8,8));
  assert(seen(round('零距離非法',s,{A1:toss('left')}),'invalidAction'));
  assert(seen(round('無旗不能投擲',s,{B1:toss('left')}),'invalidAction'));
  assert(seen(round('投擲功能關閉',s,{A1:toss('up')},'EP'),'invalidAction'));
  assert(seen(round('斜投非法',s,{A1:toss('upLeft')}),'invalidAction'));
  assert(seen(round('原地放旗保留',s,{A1:{type:'dropFlag'}}),'flagDropped'));
  s.flagIdleRounds=19;
  const out=round('投擲本身不延後重抽',s,{A1:toss('up')});
  assert(seen(out,'flagRerolled'));
}
{
  const wall=p(5,5), s=setup(p(4,5),p(6,5),[wall],[wall],false);
  const out=round('兩發均被原牆擋住，破壞只記一次',s,{A1:shoot('right'),B1:shoot('left')});
  assert.equal(out.events.filter(e=>e.type==='wallDestroyed').length,1);
  assert.equal(out.events.filter(e=>e.type==='shot'&&e.wallHit).length,2);
  assert(!seen(out,'damaged'));
  assert(!out.state.map.walls.length);
  assert(s.map.walls.length);
  assert.deepEqual(out.state.map.safeFlagCells,s.map.safeFlagCells);
  const after=round('下一回合才有貫通射線',out.state,{A1:move('right'),B1:shoot('left')});
  assert(seen(after,'damaged'));
  const a=createGeometry(s.map,2), b=createGeometry(out.state.map,2);
  assert.equal(a.distance(p(4,5),p(6,5),'A'),4);assert.equal(b.distance(p(4,5),p(6,5),'A'),2);
  assert(a.shots[a.key(p(4,5))][a.key(p(6,5))]<0);assert(b.shots[b.key(p(4,5))][b.key(p(6,5))]>=0);
}
{
  const s=setup(p(3,4),p(8,8),[p(1,4)],[p(1,4)]);
  const a=round('先把旗投向回程障礙',s,{A1:toss('left')});
  assert.deepEqual(a.state.flag.position,p(2,4));
  const b=round('放開旗後擊破路障',a.state,{A1:shoot('left')});
  const c=round('重撿同一面旗',b.state,{A1:move('left')});
  const d=round('經新開路線',c.state,{A1:move('left')});
  const e=round('穿過已開路線得分',d.state,{A1:move('left')});
  assert.equal(e.state.scores.A,1);
  assert.deepEqual(throwLanding({...b.state,characters:s.characters},p(3,4),'left'),p(1,4));
}
{
  const s=setup(p(4,5),p(2,5));
  s.characters[1].stationaryShots=2;
  const candidates=legalActions(core.getCharacterView(s,'A1').state,s.characters[0],createGeometry(s.map,2),configFor('TW'));
  assert(candidates.some(a=>a.type==='throwFlag'));
  assert.equal(createBot('attacker',42,'A1',configFor('TW'))(core.getCharacterView(s,'A1')).type,'throwFlag');
  s.characters[1].position=p(9,9);
  assert.equal(createBot('attacker',42,'A1',configFor('TW'))(core.getCharacterView(s,'A1')).type,'move');
}
{
  const throwState=setup(p(4,5),p(2,5));
  throwState.characters[1].stationaryShots=2;
  const wall=p(4,6), route=setup(p(3,6),p(9,8),[wall],[wall],false);
  const useful=structuredClone(route);
  const noBenefit=structuredClone(route);noBenefit.flag.position=p(5,2);
  const lostAdvantage=structuredClone(throwState);lostAdvantage.characters[1].position=p(9,9);
  for(const name of ['codex','attacker']){
    const choose=s=>createBot(name,0,'A1',configFor('TW'))(core.getCharacterView(s,'A1'));
    const act=choose(throwState);
    assert.equal(act.type,'throwFlag');
    assert(seen(round(name+' 主動投擲',throwState,{A1:act}),'flagThrown'));
    assert.equal(choose(lostAdvantage).type,'move');
    const shootWall=choose(useful);
    assert.deepEqual(shootWall,shoot('right'));
    assert(seen(round(name+' 主動破牆',useful,{A1:shootWall}),'wallDestroyed'));
    assert.equal(choose(noBenefit).type,'move');
  }
}
{
  const w=p(2,5), s=setup(p(3,5),p(7,8),[w,p(1,5)],[w],false);
  const after=round('拆牆新增等長的回家第一步',s,{A1:shoot('left')}).state;
  const routes=state=>{
    const g=createGeometry(state.map,2), from=state.characters[0].position;
    const home=p=>Math.min(...core.scoringCells('A',state.map,configFor('W')).map(q=>g.distance(p,q,'A')));
    return g.next[g.key(from)].filter((q,i)=>q>=0&&g.canMove(from,i,'A')&&home(g.cells[q])<home(from)).length;
  };
  assert.equal(routes(s),2);assert.equal(routes(after),3);
}
{
  const wall=p(5,5), s=setup(p(5,4),p(5,6),[wall],[wall],false);
  const first=round('同回合移動仍被牆擋，斜射可破牆',s,{A1:move('down'),B1:shoot('up')});
  assert(seen(first,'moveBlocked')&&seen(first,'wallDestroyed'));
  const diagonal=setup(p(4,4),p(7,7),[wall],[wall],false);
  assert(seen(round('斜射命中該牆',diagonal,{A1:shoot('downRight')}),'wallDestroyed'));
}
{
  const s=setup(p(4,5),p(6,4),[p(1,5)],[p(1,5)]);
  const a=round('TW 中先投擲會讓對手先搶，破牆計畫被打斷',s,{A1:toss('right'),B1:move('down')});
  assert.equal(a.state.flag.carrierId,'B1');
}
for(const seed of [42,71001,271075,371001]){
  const s=core.createInitialState(configFor('EP'),seed);
  const selected=selectWalls(s.map,seed);
  assert.deepEqual(selected,selectWalls(s.map,seed));
  assert(selected.every(q=>selected.some(r=>r.x===s.map.width-1-q.x&&r.y===q.y)&&s.map.walls.some(p=>core.samePosition(p,q))));
  assert(Math.abs(selected.length-s.map.walls.length/4)<=1);
}
{
  let tossPath=setup(p(6,4),p(8,8)), movePath=tossPath;
  for(let i=0;i<3;i++){
    const x=round('安靜地圖可反覆投擲',tossPath,{A1:toss('left')});
    const y=round('再走第一格',x.state,{A1:move('left')});
    const z=round('重撿重置等待計數',y.state,{A1:move('left')});
    assert.equal(z.state.flagIdleRounds,0);
    tossPath=z.state;
    for(let j=0;j<2;j++)movePath=core.resolveRound(movePath,{A1:move('left')},configFor('TW')).state;
  }
  assert.equal(tossPath.scores.A,1);assert.equal(movePath.scores.A,1);
  assert.equal(tossPath.round,9);assert.equal(movePath.round,6);
}
{
  const s=setup(p(2,4),p(0,3),[],[]);
  s.characters[0].team='A';s.flagIdleRounds=19;
  const result=round('先移動撿旗則沿用原版重置閒置',s,{A1:toss('left'),B1:move('down')});
  assert(seen(result,'flagPickedUp')&&!seen(result,'flagRerolled'));
}
const archived=gunzipSync(readFileSync(new URL('../phase2/raw/confirm-EP-fixed.jsonl.gz',import.meta.url))).toString().trim().split('\n').map(JSON.parse);
for(const [seed,a,b] of [[371001,'codex','codex'],[371002,'codex','attacker'],[371003,'attacker','attacker']]){
  assert.equal(play('EP',seed,a,b).hash,archived.find(r=>r.seed===seed&&r.a===a&&r.b===b).hash);
}
mkdirSync(dir+'raw',{recursive:true});
writeFileSync(dir+'raw/tactics.json',JSON.stringify(frames,null,1)+'\n');
console.log(frames.length,'固定結算，3 個第二輪 E+P 完整雜湊及鏡像選牆核對通過');
