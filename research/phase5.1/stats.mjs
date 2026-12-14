import fs from 'node:fs';
import assert from 'node:assert/strict';
import {engineFor} from '../../games/ctf/playtest/engine.ts';
import {roomConfig} from '../../games/ctf/playtest/rules.ts';
import {slots,holding} from '../../games/ctf/phase5/flags.ts';
const path=f=>new URL(f,import.meta.url),read=f=>fs.readFileSync(path(f),'utf8').trim();
import {variant} from '../../games/ctf/phase51/variants.ts';
import {dualMap,toPublicState} from '../../games/ctf/phase5/flags.ts';
import {createGeometry} from '../../games/ctf/playtest/dist/eight/bots/codex/geometry.ts';
const rows=[];
for(const group of process.argv.slice(2)){
 const plan=JSON.parse(read(group+'/plan.json'));
 const audit=JSON.parse(read(group+'/audit.json'));
 assert.equal(new Set(plan.map(x=>x.id)).size,plan.length);
 assert.equal(plan.length,audit.expected);assert.equal(audit.completed,plan.length);
 assert.deepEqual(audit.status,[0,0,0,0]);assert.deepEqual(audit.missing,[]);
 for(const {id} of plan){
  const data=JSON.parse(read(group+'/'+id+'.json'));
  assert.equal(data.id,id);
  assert.equal(data.log.length>0,true);
  rows.push({...analyze(data),group});
 }
}
// 沿用 Phase 5 統計口徑。
function analyze({id,rules,seed,a,b,log,result,scores,knockdowns}){
  const e=['GM','GMF'].includes(rules)?engineFor(rules):variant(rules),cfg=roomConfig(rules==='GMF'?'GMF':'GM');
  let s=e.createInitialState(cfg,seed,dualMap(seed).map);
  let contacts=[],dry=0,cold=0,contact=0,blocks=0,chain=0,lastFight=0,lastScore,first;
  const frames=[],equal=new Set(),taken={},geo=createGeometry(s.map,2);
  const seen=new Set(),acquired={},pick={},pending={},last={},lastContest={},behind={A:0,B:0};
  const r={id,rules,seed,a,b,n:log.length,result,scores,spawn:{},goals:{},switches:[],deficits:[],
    lastFive:0,tradeLead:0,tradeKeep:0,stop:0,stopped:0,quiet:0,drop:0,near:0,nearWin:0,nearTie:0,points:0,shots:0,moveShots:0,hits:0,ko:0,collision:0,blocked:0,repeat:0,chain:0,invalidRun:0,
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
    frames.push({round:t,actions,events,state:toPublicState(state)});
    if(state.scores.A===state.scores.B)for(const team of ['A','B'])if(behind[team])equal.add(team);
    goals.forEach((g,i)=>{
      if(g!=='intercept')return;
      r.stop++;
      if(events.some(x=>x.type==='flagDropped'&&x.characterId===s.characters[1-i].id&&x.reason!=='dropped'))r.stopped++;
    });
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
      if(x.type==='flagDropped')r.drop++;
      if(x.type==='flagAppeared'){
        const ds=state.characters.map(c=>geo.distance(c.position??s.map.spawnPoints[c.team],x.position,c.team)+c.respawnCountdown);
        if(ds[0]!==ds[1]){r.near++;if(result.winner===(ds[0]<ds[1]?'A':'B'))r.nearWin++}else r.nearTie++;
        r.spawn[k]??=x.position.y;delete pick[k]}
      if(x.type==='flagPickedUp'){
        taken[k]=t;acquired[x.characterId]={id:k};
        if(!pick[k]){pick[k]=x.characterId;r.cycles++}
        r[k==='F1'?'p1':'p2']++;
        const change=pending[x.characterId];
        if(change && change.to===k && t-change.at<=12){change.picked=t;r.success++}
        delete pending[x.characterId];
      }
      if(x.type==='scored'){
        if(acquired[x.characterId])acquired[x.characterId].scored=true;
        if(pick[k]===x.characterId)r.converted++;
        if(t-lastFight>=5)r.lastFive++;
        if(lastScore && lastScore.team!==x.team && t-lastScore.t<=10 && lastFight<lastScore.t && lastScore.leader){
          r.tradeLead++;
          if(state.scores[lastScore.team]>state.scores[x.team])r.tradeKeep++;
        }
        if(lastFight<taken[k])r.quiet++;r[k]++;r.points++;
        if(lastScore&&lastScore.team!==x.team&&t-lastScore.t<=10&&lastFight<lastScore.t)r.exchange++;
        lastScore={team:x.team,t,leader:s.scores[x.team]>s.scores[x.team==='A'?'B':'A']};
      }
    }
    s=state;
  }
  assert.deepEqual(s.result,result);assert.deepEqual(s.scores,scores);assert.deepEqual(s.knockdowns,knockdowns);
  r.first=first??'none';r.firstWon=result.winner===first;
  r.behind=behind;r.comeback=behind[result.winner]??0;
  r.equal=equal.size;
  assert.equal(s.round,log.length);assert(s.result);
  if(process.env.SAVE?.split(',').includes(id)){
    const initial=toPublicState(e.createInitialState(cfg,seed,dualMap(seed).map));
    const player=botId=>({botId,nickname:botId,botVersion:'phase51-1'});
    fs.writeFileSync(path('replays/'+id+'.json'),JSON.stringify({version:'ctf-v0.8-playtest-6',id,rules,seed,config:cfg,map:initial.map,initial,players:{A:player(a),B:player(b)},rounds:frames,roundCount:s.round,scores,knockdowns,result,status:'finished'})+'\n');
  }
  return r;
}

const lines=['# 各輪統計',''];
for(const group of process.argv.slice(2)){
 const subset=rows.filter(x=>x.group===group);
 const table=[];
 for(const v of new Set(subset.map(x=>x.rules))){
  const xs=subset.filter(x=>x.rules===v).sort((a,b)=>a.n-b.n);
  const n=xs.length,sum=f=>xs.reduce((a,x)=>a+Number(typeof f==='string'?x[f]:f(x)),0);
  const rate=(a,b=n)=>sum(a)+'/'+(typeof b==='number'?b:sum(b));
  const win=x=>x.result.winner==='A'?x.a:x.result.winner==='B'?x.b:'draw';
  const role=k=>rate(x=>win(x)===k,x=>[x.a,x.b].includes(k));
  const max=k=>Math.max(...xs.map(x=>x[k]));
  const opp=k=>sum(x=>x.goals[k+'-stop']??0)+'/'+sum(x=>['stop','stage','race'].reduce((t,j)=>t+(x.goals[k+'-'+j]??0),0));
  const deficits=sum(x=>Object.values(x.behind).filter(Boolean).length);
  table.push({案:v,場:n,中位:(xs[n/2-1].n+xs[n/2].n)/2,零射:rate(x=>!x.shots),零傷:rate(x=>!x.hits),靜送:rate('quiet','points'),末五靜送:rate('lastFive','points'),交換保領先:rate('tradeKeep','tradeLead'),攔下:rate('stopped','stop'),攔截:[opp('ahead'),opp('tie'),opp('behind')].join('、'),專項勝:role('counter'),純跑勝:role('race'),攻擊勝:role('attacker'),比分勝:role('trade'),首分勝:rate('firstWon',x=>['A','B'].includes(x.first)),無分:sum(x=>!x.points),同首:sum(x=>x.first==='both'),平局:sum(x=>!x.result.winner),無落後:sum(x=>!x.behind.A&&!x.behind.B),追平:rate('equal',deficits),逆轉:rate(x=>x.comeback>0,deficits),近旗勝:rate('nearWin','near'),等距:sum('nearTie'),交換:sum('exchange'),多交換:rate(x=>x.exchange>=3),停滯:rate(x=>x.dry>=30),持續戰滯:rate(x=>x.sustained>0),寬戰滯:rate(x=>x.fight>=30),冷場:rate(x=>x.cold>=30),最長連撞:max('chain'),掉旗拾旗:sum('drop')+'/'+(sum('p1')+sum('p2')),重訪:rate('repeat','n'),至200:rate(x=>x.n>=200),至250:rate(x=>x.n>=250)});
  console.log(v,xs.map(x=>x.id.slice(v.length+4, v.length+7)+':'+x.n+':'+x.scores.A+x.scores.B).join(' '));
 }
 lines.push('## '+group,'','|項目|'+table.map(x=>x.案).join('|')+'|','|---|'+'---|'.repeat(table.length),...Object.keys(table[0]).slice(1).map(k=>'|'+k+'|'+table.map(x=>x[k]).join('|')+'|'),'');
}
fs.writeFileSync(path('tables.md'),lines.join('\n'));
fs.writeFileSync(path('metrics.jsonl'),rows.map(x=>JSON.stringify(x)).join('\n')+'\n');
