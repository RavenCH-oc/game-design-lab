import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import * as gs from '../../dist/ctf-v1.0/index.mjs';
import { play } from '../phase6.2/match.mjs';
import { trial } from '../phase6.2/dist/trials.ts';
import { productionBot as preview } from './dist/preview.ts';
import { productionBot } from './dist/production.ts';
import { masterBot } from './dist/zero.ts';
import { arena, actionOf } from '../../games/ctf/phase62/arena.ts';
import { plans } from '../../games/ctf/phase62/tactics.ts';
import { finish } from '../../games/ctf/phase62/route.ts';
import { intercept } from '../../games/ctf/phase61/intercept.ts';
import { createGeometry } from '../../games/ctf/playtest/dist/eight/bots/codex/geometry.ts';
import { player } from './players.mjs';

const config = gs.getConfig();
export function make(kind,id) {
  if (['cover','direct','armed','flank'].includes(kind)) return player(kind,id,config);
  if (kind === 'preview') return preview('normal',id,config);
  if (kind === 'old') return productionBot('normal',id,config);
  if (kind === 'original') return productionBot('master',id,config);
  if (kind === 'zero') return masterBot(id,config);
  if (kind === 'expert') return trial(kind,id,config);
  if (['A','B','C','D','E','F','G','H','I'].includes(kind)) {
    const extra = { E:9, F:9, G:2, H:4, I:9 }[kind];
    const old = productionBot('normal',id,config), hard = productionBot('hard',id,config);
    let geo, g, planHome;
    return view => {
      const s = view.state, f = s.flag;
      const me = s.characters.find(c=>c.id===id), foe = s.characters.find(c=>c.id!==id);
      const fallback = old(view), plan = kind === 'B' && hard(view);
      geo ??= createGeometry(s.map,config.shootRange);
      if (!foe.position) return fallback;
      const theirs = f.status === 'carried' && f.carrierId !== id;
      const late = f.status === 'onGround' && geo.distance(foe.position,f.position,foe.team) === 1 &&
        geo.distance(me.position,f.position,me.team) > 1;
      if (['D','F'].includes(kind)) {
        const target = f.position ?? f.nextPosition;
        if (target && geo.distance(foe.position,target,foe.team) <
            geo.distance(me.position,target,me.team) && (f.status === 'onGround' || geo.distance(foe.position,target,foe.team) > 1)) {
          // 來不及到旗格先選對手返家一側的出口。
          const lead = geo.next[geo.key(target)].filter((k,i)=>geo.canMove(target,i,foe.team))
            .map(k=>geo.cells[k]).find(q=>Math.abs(q.x-s.map.spawnPoints[foe.team].x)<Math.abs(target.x-s.map.spawnPoints[foe.team].x));
          if (late || !lead) return intercept(s,me,foe,geo,config) ?? fallback;
          return intercept({...s,flag:{status:'onGround',position:lead}},me,foe,geo,config) ?? fallback;
        }
      }
      if (extra && f.status === 'carried' && !theirs) {
        g ??= arena(s.map,config,me.team);
        planHome ??= plans(g,g.us,g.them);
        const n = g.read(s);
        const go = finish(g,n,planHome.staging(s.lastFlagSpawn ? g.key(s.lastFlagSpawn) : -1),Math.max(0,extra-n.idle));
        if (go) return actionOf(go);
      }
      if (!theirs && !(['B','C','D','E','F'].includes(kind) && late)) return fallback;
      return plan || intercept(s, me, foe, geo, config) || fallback;
    };
  }
  return gs.createBot(kind,id);
}
function version(kind) {
  if (['old','easy','hard'].includes(kind)) return 'phase61-1';
  if (kind === 'original') return 'phase62-1';
  if (['normal','master'].includes(kind)) return 'phase63-1';
  return 'research-63';
}

function match(seed,a,b,save) {
  const {row,replay} = play(seed,a,b,true,false,make,version);
  if (save) writeFileSync(new URL('replays/'+replay.id+'.json',import.meta.url),JSON.stringify(replay)+'\n');
  let last, hurt = false;
  row.clean = {A:0,B:0};
  row.alternate = 0;
  row.damage = 0;
  for (const {events} of replay.rounds) for (const e of events) {
    if (e.type === 'damaged') { hurt = true; row.damage++; }
    if (e.type === 'scored') {
      const team = e.characterId[0];
      if (!hurt) {
        row.clean[team]++;
        if (last && last !== team) row.alternate++;
      }
      last = hurt ? null : team;
      hurt = false;
    }
  }
  return row;
}

function summary(rows) {
  const groups = new Map();
  for (const r of rows) {
    const {A,B} = r.stats;
    const k = B.kind+'-'+A.kind;
    const key = groups.has(k) ? k : A.kind+'-'+B.kind;
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push([r,key.startsWith(A.kind+'-')?'A':'B']);
  }
  console.log('對戰 W/L/D 分差 對手無傷分 交替場 傷害 奪旗 移射 回合 quiet30 inert5 P50/95/99μs');
  for (const [key,list] of groups) {
    const n = list.length;
    const sum = fn => list.reduce((v,[r,t])=>v+fn(r,t,t==='A'?'B':'A'),0);
    const avg = fn => (sum(fn)/n).toFixed(2);
    const times = list.flatMap(([r,t])=>r.stats[t].decisionUs).sort((x,y)=>x-y);
    const w = sum((r,t)=>+(r.result.winner===t)), d = sum(r=>+(r.result.winner===null));
    console.log(key,[w,n-w-d,d].join('/'),avg((r,t,u)=>r.scores[t]-r.scores[u]),avg((r,t,u)=>r.clean[u]),
      sum(r=>+(r.alternate>0)),avg(r=>r.damage),avg((r,t)=>r.stats[t].steals),avg((r,t)=>r.stats[t].moveShots),
      avg(r=>r.rounds),sum(r=>+(r.maxQuiet>=30)),sum(r=>+(r.maxInert>=5)),
      [0.5,0.95,0.99].map(p=>times[Math.ceil(times.length*p)-1]).join('/'));
  }
}
export const rowsOf = file => gunzipSync(readFileSync(file)).toString().trim().split('\n').map(JSON.parse);
if (!isMainThread) {
  for (const [seed,a,b] of workerData) parentPort.postMessage(match(seed,a,b));
} else if (import.meta.main) {
  const [out,start,count,...pairs] = process.argv.slice(2);
  if (out === 'replay') match(+start,count,pairs[0],true);
  else if (!start) summary(rowsOf(out));
  else {
    const jobs = [], rows = [], threads = 6;
    for (const pair of pairs) {
      const [left,right] = pair.split(':');
      for (const a of left.split(',')) for (const b of right.split(',')) for (let i=0;i<+count;i++)
        jobs.push([+start+i,a,b],[+start+i,b,a]);
    }
    await Promise.all(Array.from({length:threads},(_,i)=>new Promise((resolve,reject)=>{
      const w = new Worker(new URL(import.meta.url),{workerData:jobs.filter((_,k)=>k%threads===i)});
      w.on('message',row=>{ rows[i]=row; i+=threads; });
      w.on('error',reject);
      w.on('exit',code=>code ? reject(Error('exit '+code)) : resolve());
    })));
    writeFileSync(out,gzipSync(rows.map(r=>JSON.stringify(r)).join('\n')+'\n'));
    summary(rows);
  }
}
