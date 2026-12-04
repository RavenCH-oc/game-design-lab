import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {play,core,configFor,variants,dir} from './game.mjs';
import {createGeometry} from './dist/bots/codex/geometry.ts';

const rows=Object.fromEntries(variants.map(v=>[v,gunzipSync(readFileSync(dir+'raw/formal-'+v+'.jsonl.gz')).toString().trim().split('\n').map(JSON.parse)]));
const baseline=rows.EP.map(r=>[r.seed,r.a,r.b].join('/'));
for(const rs of Object.values(rows))assert.deepEqual(rs.map(r=>[r.seed,r.a,r.b].join('/')),baseline);
const samples=[];
const choose=(label,rs,items,filter,rank=()=>0)=>{
  const all=rs.flatMap(r=>items(r).filter(i=>filter(i,r)).map(i=>({r,i})));
  if(all.length)samples.push({label,...all.sort((x,y)=>rank(y.i,y.r)-rank(x.i,x.r))[0]});
};
const throws=[...rows.T,...rows.TW], walls=[...rows.W,...rows.TW];
choose('投擲反擊並回收同面旗',throws,r=>r.throws,(t,r)=>t.hit&&t.next===t.id&&r.cycles[t.cycle].result===t.id,(t)=>10*t.ko+t.hit);
choose('投擲後原持旗者擊倒對手',throws,r=>r.throws,t=>t.ko>0,t=>t.ko);
choose('投落地當回合被對手取得',throws,r=>r.throws,t=>t.next?.endsWith('1')&&t.next!==t.id&&t.r===t.nextRound);
choose('投擲後未回收而重抽',throws,r=>r.throws,t=>t.next==='reroll',t=>t.nextRound-t.r);
choose('同旗反覆投擲',throws,r=>r.throws,(t,r)=>r.cycles[t.cycle].throws>2,(t,r)=>r.cycles[t.cycle].throws);
choose('破牆並實際走過捷徑',walls,r=>r.walls,w=>w.gains.some(x=>x.home>0)&&w.walks>0,w=>w.walks);
choose('新增最短路第一步且曾被使用',walls,r=>r.walls,w=>w.forwardGain.some(n=>n>0)&&(w.walks||w.rayHits),w=>w.walks+w.rayHits);
choose('破牆後新射線打中',walls,r=>r.walls,w=>w.rayHits>0,w=>w.rayHits);
choose('破牆未走過也未用其射線',walls,r=>r.walls,w=>!w.walks&&!w.rays);
choose('破牆對對手回家更有利',walls,r=>r.walls,w=>w.gains.some(g=>!w.by.includes(g.id)&&g.home>0)&&!w.gains.some(g=>w.by.includes(g.id)&&g.home>0));
choose('投後破牆並重撿同一面旗得分',rows.TW,r=>r.throws,(t,r)=>t.next===t.id&&r.cycles[t.cycle].result===t.id&&
  r.walls.some(w=>w.r>t.r&&w.r<t.nextRound&&w.by.includes(t.id)));
choose('跨案對照的最長冷場',rows.TW,r=>[{r:null}],()=>true,(_,r)=>Math.max(...r.quiet));
choose('疑似來不及攔截仍持續追離中線',rows.EP,r=>r.points,p=>p.chase.some(t=>t.late&&t.forward&&t.away),
  p=>p.chase.filter(t=>t.late&&t.forward&&t.away).length);

const name=r=>[r.v,r.seed,r.a,r.b].join('-');
const paths=new Map();
for(const {r} of samples){
  if(paths.has(name(r)))continue;
  const replay=play(r.v,r.seed,r.a,r.b,true);assert.equal(replay.hash,r.hash);
  paths.set(name(r),true);
}
const lines=['# 實際對局選例','','檔案可逐回合核對。以下為有目的的案例選取。','',
 '| 用途 | 方案、種子、對陣 | 回合 | 終場 | 原始事件 |','| --- | --- | ---: | --- | --- |'];
for(const {label,r,i} of samples){
 lines.push('| '+[label,'['+name(r)+'](replays/'+name(r)+'.jsonl)',i.r??'—',r.scores.A+':'+r.scores.B+'，'+r.rounds+' 回',
   i.r!==null?'[事件](raw/case-details.json)':'全局'].join(' | ')+' |');
}
const eligible=samples.filter(x=>x.i.id&&x.i.to);
const selected=eligible.filter((x,i)=>eligible.findIndex(q=>name(q.r)===name(x.r)&&q.i.r===x.i.r)===i).slice(0,3);
const alternatives=[];
for(const {label,r,i} of selected){
  const [header,...log]=readFileSync(dir+'replays/'+name(r)+'.jsonl','utf8').trim().split('\n').map(JSON.parse);
  const s=i.r===1?header.initial:log[i.r-2].state;
  const who=s.characters.find(c=>c.id===i.id), geo=createGeometry(s.map,2);
  const targets=core.scoringCells(who.team,s.map,configFor(r.v));
  const dist=p=>Math.min(...targets.map(q=>geo.distance(p,q,who.team)));
  const choice=core.DIRECTIONS.map((direction,d)=>({direction,d,p:core.step(who.position,direction)}))
    .filter(c=>geo.canMove(who.position,c.d,who.team)).sort((a,b)=>dist(a.p)-dist(b.p))[0];
  const action=choice?{type:'move',direction:choice.direction}:{type:'stay'};
  const immediate=core.resolveRound(s,{...log[i.r-1].actions,[i.id]:action},configFor(r.v));
  const branch=play(r.v,r.seed,r.a,r.b,true,{r:i.r,id:i.id,action});
  alternatives.push({label,v:r.v,seed:r.seed,a:r.a,b:r.b,r:i.r,id:i.id,action,
    originalEvents:log[i.r-1].events,alternativeEvents:immediate.events,
    original:{scores:r.scores,rounds:r.rounds},alternative:{scores:branch.scores,rounds:branch.rounds}});
  lines.push('','同局第 '+i.r+' 回替代為 '+action.type+' '+(action.direction??'')+'。原終場 '+r.scores.A+':'+r.scores.B+
    '，替代終場 '+branch.scores.A+':'+branch.scores.B+'。[替代重播](replays/'+name(r)+'-alternative-'+i.r+'.jsonl)');
}
writeFileSync(dir+'case-index.md',lines.join('\n')+'\n');
writeFileSync(dir+'raw/case-details.json',JSON.stringify({samples:samples.map(({label,r,i})=>({label,v:r.v,seed:r.seed,a:r.a,b:r.b,rounds:r.rounds,scores:r.scores,event:i})),alternatives},null,2)+'\n');
console.log(paths.size,'場實際回放',alternatives.length,'個同局替代');
