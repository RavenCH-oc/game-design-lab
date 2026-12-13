import fs from 'node:fs';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {engineFor} from '../../games/ctf/playtest/engine.ts';
import {roomConfig} from '../../games/ctf/playtest/rules.ts';
import {slots,holding} from '../../games/ctf/phase5/flags.ts';
const path=f=>new URL(f,import.meta.url),read=f=>fs.readFileSync(path(f),'utf8').trim();
const maps=JSON.parse(read('raw/maps.json'));
const rows=read('raw/matches.jsonl').split('\n').map(JSON.parse).map(analyze);
assert.equal(rows.length,64);
fs.writeFileSync(path('raw/metrics.json'),JSON.stringify(rows,null,2)+'\n');
function analyze({id,rules,seed,a,b,log,result,scores,knockdowns}){
  const e=engineFor(rules),cfg=roomConfig(rules);
  let s=e.createInitialState(cfg,seed,maps.find(m=>m.seed===seed).map);
  let contacts=[],dry=0,cold=0,contact=0,blocks=0,chain=0,lastFight=0,lastScore,first;
  const seen=new Set(),acquired={},pick={},pending={},last={},lastContest={},behind={A:0,B:0};
  const r={id,rules,seed,a,b,n:log.length,result,scores,spawn:{},goals:{},switches:[],deficits:[],
    points:0,shots:0,moveShots:0,hits:0,ko:0,collision:0,blocked:0,repeat:0,chain:0,invalidRun:0,
    sustained:0,dry:0,cold:0,fight:0,cycles:0,converted:0,F1:0,F2:0,p1:0,p2:0,dual:0,double:0,exchange:0,turn:0,success:0,after:0,otherAfterPickup:0,otherAfterScore:0};
  const inc=k=>r.goals[k]=(r.goals[k]??0)+1;
  for(const [actions,...goals] of log){
    const t=s.round+1;
    const sig=JSON.stringify([s.characters,s.flag,s.second?.flag,s.scores,s.knockdowns]);
    if(seen.has(sig))r.repeat++;
    seen.add(sig);
    for(const [i,c] of s.characters.entries()){
      const g=goals[i],other=s.characters[1-i],diff=s.scores[c.team]-s.scores[other.team];
      const band=diff<0?'behind':diff>0?'ahead':'tie';
      if(diff<0)behind[c.team]=Math.max(-diff,behind[c.team]);
      if(g==='down')continue;
      if(holding(s,other.id))inc(band+'-'+(g==='intercept'?'stop':g==='stage'?'stage':'race'));
      if(/^F/.test(g)){
        inc(g);
        if(last[i]==='home')r.after++;
        const taken=acquired[c.id];
        if(taken && taken.id!==g){
          r.otherAfterPickup++;
          if(taken.scored)r.otherAfterScore++;
          delete acquired[c.id];
        }
        if(last[i]!==g && /^F/.test(last[i])){
          r.turn++;
          if(lastContest[i]>=t-3 && slots(s).some(f=>f.flagId===last[i]&&f.flag.status==='onGround')){
            const item={at:t,who:c.id,to:g};
            r.switches.push(item);
            pending[c.id]=item;
          }
        }
        if(g===goals[1-i])lastContest[i]=t;
      }
      last[i]=g;
    }
    const {state,events}=e.resolveRound(s,actions,cfg);
    const of=k=>events.filter(x=>x.type===k);
    const blocked=of('moveBlocked'),body=blocked.filter(x=>['sameTarget','swap','occupied'].includes(x.reason));
    r.blocked+=blocked.length;r.collision+=body.length;
    r.chain=Math.max(r.chain,chain=body.length?chain+1:0);
    r.invalidRun=Math.max(r.invalidRun,blocks=blocked.length?blocks+1:0);
    r.shots+=of('shot').length;r.moveShots+=of('shot').filter(e=>e.moveShoot).length;
    r.hits+=of('damaged').length;r.ko+=of('knockedDown').length;
    if(of('shot').length||body.length)lastFight=t;
    if(slots(state).every(f=>f.flag.status==='carried')&&state.second)r.dual++;
    const scored=of('scored');
    if(scored.length===2)r.double++;
    if(!first&&scored.length)first=scored.length===2?'both':scored[0].team;
    r.cold=Math.max(r.cold,cold=scored.length||of('knockedDown').length?0:cold+1);
    if(scored.length){dry=contact=0;contacts=[]}
    else{
      r.dry=Math.max(r.dry,++dry);
      if(of('damaged').length||of('knockedDown').length)contact++;
      if(of('damaged').length)contacts.push(t);
      if(dry>=30 && [0,10,20].every(offset=>contacts.some(j=>j>t-offset-10 && j<=t-offset)))r.sustained++;
      if(contact>=3)r.fight=Math.max(r.fight,dry);
    }
    for(const x of events){
      const k=x.flagId??'F1';
      if(x.type==='flagAppeared'){r.spawn[k]??=x.position.y;delete pick[k]}
      if(x.type==='flagPickedUp'){
        acquired[x.characterId]={id:k};
        if(!pick[k]){pick[k]=x.characterId;r.cycles++}
        r[k==='F1'?'p1':'p2']++;
        const change=pending[x.characterId];
        if(change && change.to===k && t-change.at<=12){change.picked=t;r.success++}
        delete pending[x.characterId];
      }
      if(x.type==='scored'){
        if(acquired[x.characterId])acquired[x.characterId].scored=true;
        if(pick[k]===x.characterId)r.converted++;
        r[k]++;r.points++;
        if(lastScore&&lastScore.team!==x.team&&t-lastScore.t<=10&&lastFight<lastScore.t)r.exchange++;
        lastScore={team:x.team,t};
      }
    }
    s=state;
  }
  assert.deepEqual(s.result,result);assert.deepEqual(s.scores,scores);assert.deepEqual(s.knockdowns,knockdowns);
  r.first=first??'none';r.firstWon=result.winner===first;
  r.behind=behind;r.comeback=behind[result.winner]??0;
  return r;
}
const out=['# Phase 5 統計附表','','各組依序為自我、換邊混合、合併。分母與定義見[報告](ctf-phase5-report.md)。',''];
for(const [name,select] of [['自我',x=>x.a===x.b],['混合',x=>x.a!==x.b],['合併',()=>true]]){
 const table=[];
 for(const rules of ['G','GM','GF','GMF']){
  const xs=rows.filter(x=>select(x)&&x.rules===rules).sort((a,b)=>a.n-b.n),n=xs.length;
  const sum=f=>xs.reduce((s,x)=>s+(typeof f==='string'?x[f]:Number(f(x))),0);
  const rate=k=>(sum(k)*100/sum('n')).toFixed(2);
  const max=k=>Math.max(...xs.map(x=>x[k]));
  const by=k=>sum(x=>x.goals[k]??0);
  const obj={案:rules,場:n,平均:sum('n')/n,中位:(xs[n/2-1].n+xs[n/2].n)/2,最短:xs[0].n,至200:sum(x=>x.n>=200),至250:sum(x=>x.n===250),
    首分勝:sum(x=>x.firstWon)+'/'+sum(x=>['A','B'].includes(x.first)),逆轉:[1,2].map(i=>sum(x=>x.comeback>=i)+'/'+sum(x=>Object.values(x.behind).filter(v=>v>=i).length)).join('、'),
    百回分射傷倒撞:['points','shots','hits','ko','collision'].map(rate).join(' / '),移射:sum('moveShots'),最長撞阻:max('chain')+'/'+max('invalidRun'),重訪率:rate('repeat'),首拾送回:sum('converted')+'/'+sum('cycles'),
    無分戰滯冷場:['dry','fight','cold'].map(k=>sum(x=>x[k]>=30)).join('/'),持續交戰:sum(x=>x.sustained>0),最長無分:max('dry'),
    αβ拾與分:[sum('p1'),sum('p2'),sum('F1'),sum('F2')].join('/'),雙持率:rate('dual'),雙分:sum('double'),無交戰交換:sum('exchange'),換點:sum('turn'),轉點成功:sum('success')+'/'+sum(x=>x.switches.length),拾後轉另旗及其中已得分:sum('otherAfterPickup')+'/'+sum('otherAfterScore'),
    目標:by('F1')+'/'+by('F2'),攔截競速待機:['ahead','tie','behind'].map(b=>['stop','race','stage'].map(k=>by(b+'-'+k)).join('/')).join('、')};
  table.push(obj);
 }
 out.push('## '+name,'','| 指標 | G | GM | GF | GMF |','|---|---:|---:|---:|---:|',...Object.keys(table[0]).slice(1).map(k=>'| '+k+' | '+table.map(x=>x[k]).join(' | ')+' |'),'');
}
fs.writeFileSync(path('tables.md'),out.join('\n'));
for(const [folder,file,v] of [['phase4','G-641001-codex-codex','G'],['phase4','GM-641001-codex-codex','GM'],['phase4.1','primary-MC3-671001-codex-codex','MC3']]){
 const [h,...frames]=gunzipSync(fs.readFileSync(path('../'+folder+'/replays/'+file+'.jsonl.gz'))).toString().trim().split('\n').map(JSON.parse);
 let s=h.initial;
 for(const f of frames){
   const next=engineFor(v).resolveRound(s,f.actions,h.config??roomConfig(v));
   assert.deepEqual(next.events,f.events);assert.deepEqual(next.state,f.state);s=next.state;
 }
 console.log(file,frames.length);
}
