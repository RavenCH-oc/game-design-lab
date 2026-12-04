import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {survey} from './routes.ts';

export const folder=fileURLToPath(new URL('./',import.meta.url));
export const design=JSON.parse(readFileSync(folder+'design.json'));
export const dirs=['up','down','left','right','upLeft','upRight','downLeft','downRight'];
export function flavor(v,fix=false){return (['B','E'].includes(v[0])?'eight':'straight')+(v.endsWith('P')?'P':'')+(fix?'Fix':'');}
export async function rules(v,fix=false){
  const path='./dist/'+flavor(v,fix)+'/';
  const core=await import(path+'core/index.ts');
  const {createMatchBots}=await import(path+'scripts/matchRunner.ts');
  const {createGeometry}=await import(path+'bots/codex/geometry.ts');
  return {core,createMatchBots,createGeometry,config:{...core.CTF_CONFIG,shootRange:'CE'.includes(v[0])?2:3}};
}
const bump=(obj,k,n=1)=>{obj[k]=(obj[k]??0)+n;};
export function play(rules,v,fix,seed,a,b,mapInfo,options={}){
  const {core,config,createMatchBots,createGeometry}=rules;
  let s=core.createInitialState(config,seed);
  const info=mapInfo??survey(s.map);
  const bots=createMatchBots(a,b,seed,config);
  const geo=createGeometry(s.map,config.shootRange);
  const homes=Object.fromEntries(['A','B'].map(t=>[t,geo.cells.map(p=>Math.min(...core.scoringCells(t,s.map,config).map(g=>geo.distance(p,g,t))))]));
  const home=(t,p)=>p?homes[t][geo.key(p)]:null;
  function threatens(enemy,p,immune){
    return !!(enemy.position && !enemy.overheated && !immune &&
      geo.shotsFor(core.shootRangeOf(enemy,config))[geo.key(enemy.position)][geo.key(p)]>=0);
  }
  const hash=createHash('sha256'), visited=new Set();
  const m={v,fix,seed,a,b,shots:0,hits:0,damage:0,diagonal:0,diagHits:0,ko:0,mutual:0,mutualRepeat:0,
    blocked:0,sameTarget:0,invalid:0,terrain:0,repeats:0,carry:0,stalled:0,covered:0,rerolls:0,
    missRuns:0,missShots:0,quiet:[],actions:{},timing:{},cycles:[]};
  const trace=options.trace?[{seed,v,fix,a,b,map:s.map}]:null;
  let quiet=0,lastMutual=-Infinity,cycle=null,leg=null;
  const misses={A1:0,B1:0};
  while(!s.result){
    const round=s.round+1,actions={};
    for(const c of s.characters)if(c.position){
      const view=core.getCharacterView(s,c.id);
      assert(!('seed' in view.state || 'rngState' in view.state));
      if(options.replay)actions[c.id]=options.replay[s.round].actions[c.id];
      else{
        const t0=performance.now();actions[c.id]=bots[c.id](view);const ms=performance.now()-t0;
        const timing=m.timing[c.id]??={n:0,sum:0,max:0};timing.n++;timing.sum+=ms;timing.max=Math.max(timing.max,ms);
      }
      const act=actions[c.id];bump(m.actions,act.type+(act.direction?'/'+act.direction:''));
    }
    const {state:n,events}=core.resolveRound(s,actions,config);
    if(options.replay)assert.deepEqual(events,options.replay[s.round].events);
    hash.update(JSON.stringify([actions,events,n]));
    if(trace)trace.push({r:round,actions,events,characters:n.characters,flag:n.flag,scores:n.scores,ko:n.knockdowns});
    const any=t=>events.some(e=>e.type===t);
    if(any('scored')||any('knockedDown')){if(quiet)m.quiet.push(quiet);quiet=0;}else quiet++;
    if(events.filter(e=>e.type==='knockedDown').length===2){
      m.mutual++;if(round-lastMutual<=30)m.mutualRepeat++;lastMutual=round;
    }
    if(s.flag.status==='carried'){
      const id=s.flag.carrierId, carrier=s.characters.find(c=>c.id===id),def=s.characters.find(c=>c.id!==id);
      const p=carrier.position,d=home(carrier.team,p);
      const next=geo.next[geo.key(p)].filter((j,i)=>j>=0&&geo.canMove(p,i,carrier.team)&&homes[carrier.team][j]<d);
      if(next.length && next.every(j=>homes[carrier.team][j]>0&&threatens(def,geo.cells[j],carrier.invulnerableRoundsLeft)))m.covered++;
      const moved=events.find(e=>e.type==='moved'&&e.characterId===id);
      m.carry++;if(!moved || home(carrier.team,moved.to)>=d)m.stalled++;
    }
    for(const e of events){
      if(e.type==='shot'){
        m.shots++;if(e.hitId)m.hits++;
        if(dirs.indexOf(e.direction)>=4){m.diagonal++;if(e.hitId)m.diagHits++;}
      }
      if(e.type==='damaged')m.damage+=e.damage;
      if(e.type==='knockedDown')m.ko++;
      if(e.type==='moveBlocked'){
        m.blocked++;if(e.reason==='sameTarget')m.sameTarget++;
        if(['wall','outOfBounds','enemySpawn'].includes(e.reason))m.terrain++;
      }
      if(e.type==='invalidAction')m.invalid++;
      if(e.type==='flagAppeared'){
        assert(!cycle);cycle={start:round,y:e.position.y,legs:[],end:null,result:'open'};m.cycles.push(cycle);
      }
      if(e.type==='flagPickedUp'){
        assert(cycle&&!leg);
        const c=s.characters.find(c=>c.id===e.characterId),def=s.characters.find(z=>z.id!==c.id);
        const site=info.find(k=>k.y===cycle.y);
        leg={id:c.id,r:round,p:e.position,before:c.position,def:def.position,hp:c.hp,dhp:def.hp,
          heat:def.overheated,immune:c.invulnerableRoundsLeft,score:s.scores[c.team]-s.scores[def.team],
          home:home(c.team,e.position),defHome:home(def.team,def.position),
          defDist:def.position?geo.distance(def.position,e.position,def.team):null,
          threat:threatens(def,e.position,c.invulnerableRoundsLeft),safe:site.allowed,exits:site.exits,
          end:null,result:'open'};
        cycle.legs.push(leg);
      }
      if(e.type==='flagDropped'){assert.equal(leg?.id,e.characterId);leg.end=round;leg.result=e.reason;leg=null;}
      if(e.type==='scored'){
        assert.equal(leg?.id,e.characterId);leg.end=round;leg.result='score';
        cycle.result=e.characterId;cycle.end=round;cycle=null;leg=null;
      }
      if(e.type==='flagRerolled'){assert(cycle&&!leg);cycle.result='reroll';cycle.end=round;cycle=null;m.rerolls++;}
    }
    for(const id of Object.keys(misses)){
      const missed=events.some(e=>e.type==='shot'&&e.shooterId===id&&!e.hitId);
      if(missed){misses[id]++;if(misses[id]===3){m.missRuns++;m.missShots+=3;}else if(misses[id]>3)m.missShots++;}
      else misses[id]=0;
    }
    const key=JSON.stringify([n.phase,n.characters,n.flag,n.lastFlagSpawn,n.scores,n.knockdowns]);
    if(visited.has(key))m.repeats++;visited.add(key);s=n;
  }
  if(quiet)m.quiet.push(quiet);
  assert.equal(m.invalid+m.terrain,0);
  assert.equal(m.sameTarget%2,0);
  assert.equal(m.cycles.filter(c=>['A1','B1'].includes(c.result)).length,s.scores.A+s.scores.B);
  if(trace){mkdirSync(folder+'replays',{recursive:true});
    writeFileSync(folder+'replays/'+[v,fix?'fixed':'original',seed,a,b].join('-')+'.jsonl',trace.map(x=>JSON.stringify(x)).join('\n')+'\n');}
  return {...m,rounds:s.round,scores:s.scores,...s.result,hash:hash.digest('hex')};
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const [v,seed,a,b,which]=process.argv.slice(2),fix=which==='fixed';
  const r=play(await rules(v,fix),v,fix,+seed,a,b,null,{trace:true});
  console.log(r.hash,r.rounds,r.scores);
}
