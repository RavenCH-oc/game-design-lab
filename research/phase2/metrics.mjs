import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {folder} from './game.mjs';
export const read=name=>gunzipSync(readFileSync(folder+'raw/'+name+'.jsonl.gz')).toString().trim().split('\n').filter(Boolean).map(JSON.parse);
export const sum=(rs,f=x=>x)=>rs.reduce((s,x)=>s+Number(f(x)),0);
export const mean=rs=>rs.length?sum(rs)/rs.length:NaN;
export const median=rs=>{const a=[...rs].sort((x,y)=>x-y);return a.length?(a[(a.length-1)>>1]+a[a.length>>1])/2:NaN;};
export const group=r=>r.a===r.b?(r.a==='codex'?'CC':'TT'):'CT';
export const fmt=(x,n=1)=>Number.isFinite(x)?x.toFixed(n):'—';
export const pct=(n,d)=>fmt(100*n/d);
export const rawPct=(n,d)=>n+'/'+d+'（'+pct(n,d)+'%）';
export function measurements(r){
  const first=r.cycles.find(c=>c.legs.length)?.legs[0];
  const m={games:1,rounds:r.rounds,draw:+!r.winner,zero:+!(r.scores.A+r.scores.B),cap:+(r.rounds>=200),full:+(r.rounds===250),
    sideA:+(r.winner==='A'),sideB:+(r.winner==='B'),pickedGame:+!!first,winFirst:+!!(first&&first.id[0]===r.winner),
    drawFirst:+!!(first&&!r.winner),cycles:r.cycles.length,first:0,later:0,firstGoal:0,firstLegGoal:0,laterGoal:0,
    instant:0,other:0,rerollFirst:0,open:0,times:[],points:r.scores.A+r.scores.B};
  for(const k of [1,3,5]){m['risk'+k]=0;m['obs'+k]=0;}
  for(const c of r.cycles){
    const f=c.legs[0];if(!f)continue;m.first++;m.later+=c.legs.length-1;
    m.firstGoal+=c.result===f.id;m.firstLegGoal+=f.result==='score';m.open+=c.result==='open';
    m.other+=c.legs.some(l=>l.id!==f.id);m.rerollFirst+=c.result==='reroll';
    m.instant+=f.end===f.r&&['hit','knockedDown'].includes(f.result);
    for(const k of [1,3,5]){
      if(f.result!=='open'||r.rounds-f.r>=k)m['obs'+k]++;
      if(!['open','score'].includes(f.result)&&f.end-f.r<=k)m['risk'+k]++;
    }
    m.laterGoal+=c.legs.slice(1).filter(l=>l.result==='score').length;
    m.times.push(...c.legs.filter(l=>l.result==='score').map(l=>l.end-l.r));
  }
  for(const k of [10,20,30]){
    const runs=r.quiet.filter(n=>n>=k);m['q'+k]=runs.length;m['qr'+k]=sum(runs);m['qg'+k]=+(runs.length>0);
  }
  return Object.assign(m,Object.fromEntries(['shots','hits','ko','damage','diagonal','diagHits','missRuns','missShots','mutual','mutualRepeat','blocked','sameTarget','invalid','terrain','carry','stalled','covered','repeats','rerolls'].map(k=>[k,r[k]])));
}
export function aggregate(rows){
  const out={times:[]};
  for(const r of rows){
    const m=r.metric??measurements(r);
    for(const [k,x] of Object.entries(m)){if(k==='times')out.times.push(...x);else out[k]=(out[k]??0)+x;}
  }
  return out;
}
// 各種子為一叢集，混合對局的兩個座位一起重抽；比例用抽樣後總分子／總分母。
export const signatures={
  cap:['cap','games',100],rounds:['rounds','games',1],cold:['qr30','rounds',100],stall:['stalled','carry',100],
  goal:['firstGoal','first',100],fire:['shots','rounds',100],hits:['hits','shots',100],
  block:['covered','carry',100],immediate:['instant','first',100],mutual:['mutual','rounds',100],
  firstWin:['winFirst','pickedGame',100],firstDraw:['drawFirst','pickedGame',100]
};
export function contrast(groups,coefs,key,iterations=2000){
  const [num,den,scale]=signatures[key];
  const dict=groups.map(rows=>{
    const map=new Map();
    for(const r of rows){const m=r.metric??measurements(r),v=map.get(r.seed)??[0,0];v[0]+=m[num];v[1]+=m[den];map.set(r.seed,v);}
    return map;
  });
  const seeds=[...dict[0].keys()].filter(s=>dict.every(d=>d.has(s))).sort((a,b)=>a-b);
  const clusters=seeds.map(s=>dict.flatMap(d=>d.get(s)));
  // 總量先按方案加總，再算差值。
  function estimate(indices){
    const totals=Array(2*groups.length).fill(0);
    for(const i of indices){const cl=clusters[i];for(let j=0;j<totals.length;j++)totals[j]+=cl[j];}
    return coefs.reduce((v,c,j)=>v+c*scale*totals[2*j]/totals[2*j+1],0);
  }
  let state=197773;
  const next=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
  const index=seeds.map((_,i)=>i);
  const point=estimate(index),boot=[];
  for(let i=0;i<iterations;i++){
    const x=estimate(index.map(()=>Math.floor(next()*index.length)));if(Number.isFinite(x))boot.push(x);
  }
  boot.sort((a,b)=>a-b);
  return [point,boot[Math.floor(.025*boot.length)],boot[Math.min(boot.length-1,Math.floor(.975*boot.length))]];
}
