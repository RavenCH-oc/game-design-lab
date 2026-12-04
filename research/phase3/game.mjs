import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import { performance } from 'node:perf_hooks';
import {mkdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import * as core from './dist/core/index.ts';
import {createBot} from './dist/bots/index.ts';
import {createGeometry} from './dist/bots/codex/geometry.ts';
import {key,selectWalls} from './mechanics.ts';
export {core};
export const dir=fileURLToPath(new URL('./',import.meta.url));
export const variants=['EP','T','W','TW'];
export const configFor=v=>({...core.CTF_CONFIG,shootRange:2,...(v.includes('T')?{throwFlag:true}:{})});
const total = (xs,f=x=>x)=>xs.reduce((n,x)=>n+Number(f(x)),0);
const man = (a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
const same=core.samePosition;
const mid=map=>Math.floor(map.width/2);
const teams=['A','B'];

export function play(v,seed,a,b,trace=false,override){
  const config=configFor(v);
  let s=core.createInitialState(config,seed);
  if(v.includes('W'))s.map.breakable=selectWalls(s.map,seed);
  const initial=s, bots=[a,b].map((name,i)=>createBot(name,seed,teams[i]+'1',config));
  const m={v,seed,a,b,shots:0,hits:0,damage:0,diagonal:0,diagHits:0,ko:0,mutual:0,mutualRepeat:0,blocked:0,sameTarget:0,invalid:0,terrain:0,
    repeats:0,carry:0,stalled:0,covered:0,rerolls:0,missRuns:0,missShots:0,quiet:[],cycles:[],throws:[],drops:0,walls:[],
    wallShots:0,collateralWallShots:0,initialBreakable:s.map.breakable?.length??0,totalWalls:s.map.walls.length,wallMoves:0,newLines:0,newHits:0,
    points:[],milestones:{},timing:{sum:0,n:0,max:0,attackerSum:0,attackerN:0,attackerMax:0}};
  const hash=createHash('sha256'),seen=new Set(), records=trace?[{v,seed,a,b,initial}]:null;
  const originalGeo=createGeometry(s.map,2), opened=new Set();
  let geo=originalGeo, cycle=null,leg=null, pendingThrow=null, quiet=0,lastMutual=-Infinity;
  const misses={A1:0,B1:0}, chase=[];
  const homes=(g,map,t,p)=>p?Math.min(...core.scoringCells(t,map,config).map(c=>g.distance(p,c,t))):null;
  const dist=(g,c,p)=>c.position?g.distance(c.position,p,c.team):null;
  const shootAt=(g,c,p)=>!!(c.position&&!c.overheated&&g.shotsFor(core.shootRangeOf(c,config))[g.key(c.position)][g.key(p)]>=0);
  const seekTemps=(g,state,c)=>{const cells=core.flagCandidateCells(state.map).filter(p=>!state.lastFlagSpawn||!same(p,state.lastFlagSpawn));
    return c.position?total(cells,p=>dist(g,c,p))/cells.length:null;};
  while(!s.result){
    const r=s.round+1, acts={};
    for(const [i,c] of s.characters.entries())if(c.position){
      const view=core.getCharacterView(s,c.id);
      assert(!('seed' in view.state||'rngState' in view.state));
      const t=performance.now();acts[c.id]=bots[i](view);const elapsed=performance.now()-t;
      if((i?b:a)==='codex'){m.timing.sum+=elapsed;m.timing.n++;m.timing.max=Math.max(m.timing.max,elapsed);}
      else{m.timing.attackerSum+=elapsed;m.timing.attackerN++;m.timing.attackerMax=Math.max(m.timing.attackerMax,elapsed);}
    }
    if(override&&r===override.r) acts[override.id]=override.action;
    const {state:n,events}=core.resolveRound(s,acts,config);
    const event=t=>events.find(e=>e.type===t);
    const moved=id=>events.find(e=>e.type==='moved'&&e.characterId===id);
    const score=event('scored'), bs=events.filter(e=>e.type==='wallDestroyed');
    const ng=bs.length?createGeometry(n.map,2):geo;
    hash.update(JSON.stringify([acts,events,n]));
    if(records)records.push({r,actions:acts,events,state:n});
    if(score||event('knockedDown')){if(quiet)m.quiet.push(quiet);quiet=0;}else quiet++;
    if(events.filter(e=>e.type==='knockedDown').length===2){m.mutual++;m.mutualRepeat+=r-lastMutual<=30;lastMutual=r;}
    const carrier=s.flag.status==='carried'?s.characters.find(c=>c.id===s.flag.carrierId):null;
    if(carrier){
      const p=carrier.position, d=homes(geo,s.map,carrier.team,p), enemy=s.characters.find(c=>c.id!==carrier.id);
      const to=moved(carrier.id)?.to;
      const progress=geo.next[geo.key(p)].filter((k,i)=>k>=0&&geo.canMove(p,i,carrier.team)&&homes(geo,s.map,carrier.team,geo.cells[k])<d);
      m.carry++;if(!to||homes(geo,s.map,carrier.team,to)>=d)m.stalled++;
      if(progress.length&&progress.every(k=>homes(geo,s.map,carrier.team,geo.cells[k])>0&&!carrier.invulnerableRoundsLeft&&shootAt(geo,enemy,geo.cells[k])))m.covered++;
      const em=moved(enemy.id)?.to;
      if(em && enemy.position){
        const separation=geo.distance(enemy.position,p,enemy.team);
        chase.push({r,id:enemy.id,away:Math.abs(em.x-mid(s.map))>Math.abs(enemy.position.x-mid(s.map)),
          forward:geo.distance(em,p,enemy.team)<separation,late:separation>d+2,home:d,separation});
      }
    }
    if(pendingThrow && r-pendingThrow.r<=5){
      const id=pendingThrow.id;
      pendingThrow.fire+=events.filter(e=>e.type==='shot'&&e.shooterId===id).length;
      pendingThrow.hit+=events.filter(e=>e.type==='shot'&&e.shooterId===id&&e.hitId).length;
      pendingThrow.ko+=events.filter(e=>e.type==='knockedDown'&&e.byIds.includes(id)).length;
      pendingThrow.breaks+=bs.filter(e=>e.shooterIds.includes(id)).length;
    }
    for(const e of events){
      if(e.type==='shot'){
        m.shots++;m.hits+=!!e.hitId;
        if(!core.DIRECTIONS.includes(e.direction)){m.diagonal++;m.diagHits+=!!e.hitId;}
        if(e.wallHit){
          m.wallShots++;
          const opponent=n.characters.find(c=>c.id!==e.shooterId);
          const before=s.characters.find(c=>c.id===opponent.id);
          const target=moved(opponent.id)?.to??before.position;
          if(target&&core.rangeInDirection(e.direction,e.range)>0){
            const clean={...s.map,walls:s.map.walls.filter(p=>!same(p,e.wallHit))};
            let p=e.from;
            for(let k=0;k<e.range;k++){p=core.step(p,e.direction);if(core.isWall(p,clean))break;if(same(p,target)){m.collateralWallShots++;break;}}
          }
        }
        if(opened.size){
          let p=e.from;
          for(let i=0;i<e.range&&!same(p,e.endPosition);i++){
            p=core.step(p,e.direction);
            if(opened.has(key(p))){
              m.newLines++;m.newHits+=!!e.hitId;
              const wall=m.walls.find(w=>same(w.p,p));
              if(wall){wall.rays++;wall.rayHits+=!!e.hitId;wall.firstRay??=r;}
              break;
            }
          }
        }
      }
      if(e.type==='damaged')m.damage+=e.damage;
      if(e.type==='knockedDown')m.ko++;
      if(e.type==='invalidAction')m.invalid++;
      if(e.type==='moveBlocked'){m.blocked++;m.sameTarget+=e.reason==='sameTarget';m.terrain+=['wall','outOfBounds','enemySpawn'].includes(e.reason);}
      if(e.type==='moved'&&opened.has(key(e.to))){
        m.wallMoves++;
        for(const wall of m.walls)if(same(wall.p,e.to)){wall.walks++;wall.firstWalk??=r;}
      }
      if(e.type==='flagAppeared'){assert(!cycle);cycle={start:r,y:e.position.y,legs:[],throws:0,result:'open'};m.cycles.push(cycle);}
      if(e.type==='flagThrown'){
        assert(cycle&&leg);leg.end=r;leg.result='throw';leg=null;cycle.throws++;
        pendingThrow={r,id:e.characterId,d:e.direction,from:e.from,to:e.position,steps:man(e.from,e.position),cycle:m.cycles.length-1,
          before:teams.map(t=>homes(geo,s.map,t,e.from)),after:teams.map(t=>homes(geo,s.map,t,e.position)),
          next:null,nextRound:null,fire:0,hit:0,ko:0,breaks:0};
        m.throws.push(pendingThrow);
      }
      if(e.type==='flagDropped'){
        assert.equal(leg?.id,e.characterId);leg.end=r;leg.result=e.reason;leg=null;
        if(e.reason==='dropped')m.drops++;
      }
      if(e.type==='flagPickedUp'){
        assert(cycle&&!leg);
        if(pendingThrow && pendingThrow.next===null){pendingThrow.next=e.characterId;pendingThrow.nextRound=r;}
        leg={id:e.characterId,r,end:null,result:'open'};cycle.legs.push(leg);
      }
      if(e.type==='scored'){
        assert.equal(leg?.id,e.characterId);leg.end=r;leg.result='score';leg=null;cycle.result=e.characterId;cycle=null;pendingThrow=null;
        const own=e.team, opp=core.otherTeam(own), scorer=n.characters.find(c=>c.team===own), defender=n.characters.find(c=>c.team===opp);
        m.points.push({r,team:own,before:s.scores,after:e.scores,
          candidate:[seekTemps(ng,n,scorer),seekTemps(ng,n,defender)],hp:[scorer.hp,defender.hp],
          chase:chase.filter(x=>x.r>=r-5&&x.id===defender.id),next:null});
        chase.length=0;
        const {A,B}=e.scores, k=[Math.max(A,B),Math.min(A,B)].join(':');
        if(A!==B)m.milestones[k]??=(A>B?'B':'A');
      }
      if(e.type==='flagRerolled'){
        assert(cycle&&!leg);cycle.result='reroll';cycle=null;m.rerolls++;
        if(pendingThrow&&pendingThrow.next===null){pendingThrow.next='reroll';pendingThrow.nextRound=r;}
        pendingThrow=null;
      }
      if(e.type==='flagAnnounced'&&m.points.length){
        const latest=m.points.at(-1);
        if(!latest.next){
          const chars=[latest.team,core.otherTeam(latest.team)].map(t=>n.characters.find(c=>c.team===t));
          latest.next={r,position:e.position,distance:chars.map(c=>dist(ng,c,e.position)),hp:chars.map(c=>c.hp)};
        }
      }
    }
    for(const e of bs){
      opened.add(key(e.position));
      const goal=s.flag.status==='onGround'?s.flag.position:s.flag.status==='announced'?s.flag.nextPosition:carrier?.position;
      const gains=s.characters.map(c=>({id:c.id,home:c.position?homes(geo,s.map,c.team,c.position)-homes(ng,n.map,c.team,c.position):0,
        approach:goal&&c.position?geo.distance(c.position,goal,c.team)-ng.distance(c.position,goal,c.team):0}));
      const exitGain=s.characters.map(c=>c.position?
        ng.next[ng.key(c.position)].filter((p,i)=>p>=0&&ng.canMove(c.position,i,c.team)).length-
        geo.next[geo.key(c.position)].filter((p,i)=>p>=0&&geo.canMove(c.position,i,c.team)).length:0);
      const shortestOptions=(g,map,c)=>{
        if(!c.position)return 0;
        const d=homes(g,map,c.team,c.position);
        return g.next[g.key(c.position)].filter((p,i)=>p>=0&&g.canMove(c.position,i,c.team)&&homes(g,map,c.team,g.cells[p])<d).length;
      };
      const forwardGain=s.characters.map(c=>shortestOptions(ng,n.map,c)-shortestOptions(geo,s.map,c));
      m.walls.push({r,p:e.position,by:e.shooterIds,phase:s.flag.status,gains,exitGain,forwardGain,walks:0,rays:0,rayHits:0,firstWalk:null,firstRay:null});
    }
    for(const id of Object.keys(misses)){
      if(events.some(e=>e.type==='shot'&&e.shooterId===id&&!e.hitId&&!e.wallHit)){
        misses[id]++;if(misses[id]===3){m.missRuns++;m.missShots+=3;}else if(misses[id]>3)m.missShots++;
      }else misses[id]=0;
    }
    const version=JSON.stringify([n.phase,n.characters,n.flag,n.lastFlagSpawn,n.scores,n.knockdowns,n.map.breakable]);
    if(seen.has(version))m.repeats++;seen.add(version);
    s=n;geo=ng;
  }
  if(quiet)m.quiet.push(quiet);
  if(records){mkdirSync(dir+'replays',{recursive:true});writeFileSync(dir+'replays/'+[v,seed,a,b,override?'alternative-'+override.r:null].filter(x=>x!==null).join('-')+'.jsonl',records.map(x=>JSON.stringify(x)).join('\n')+'\n');}
  return {...m,rounds:s.round,scores:s.scores,...s.result,hash:hash.digest('hex')};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const [v,seed,a='codex',b='codex',round,id,act,direction]=process.argv.slice(2);
  const m=play(v,Number(seed),a,b,true,round?{r:Number(round),id,action:direction?{type:act,direction}:{type:act}}:undefined);
  console.log(m.hash,m.rounds,m.scores,m.throws.length,m.walls.length);
}
