import {Worker,isMainThread,workerData,parentPort} from 'node:worker_threads';
import {mkdirSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {folder,design,rules,play} from './game.mjs';
import {survey} from './routes.ts';
import {CTF_CONFIG,createInitialState} from '../../games/ctf/core/index.ts';

const save=(file,rs)=>{
  const path=folder+'raw/'+file+'.jsonl.gz';
  writeFileSync(path+'.tmp',gzipSync(rs.map(r=>JSON.stringify(r)).join('\n')+'\n'));
  renameSync(path+'.tmp',path);
};
if(isMainThread){
  const [split,selected,workers='8']=process.argv.slice(2);
  const setting=design[split];assert(setting?.start);
  const variants=selected?selected.split(','):split==='control'?['A','C','E']:design.variants;
  const seeds=Array.from({length:setting.self},(_,i)=>setting.start+i);
  mkdirSync(folder+'raw',{recursive:true});
  const chunks=Array.from({length:Math.min(+workers,seeds.length)},()=>[]);
  seeds.forEach((s,i)=>chunks[i%chunks.length].push(s));
  const result=await Promise.all(chunks.map(chunk=>new Promise((ok,fail)=>{
    const w=new Worker(new URL(import.meta.url),{workerData:{chunk,split,setting,variants}});
    w.once('message',ok);w.once('error',fail);w.once('exit',code=>{if(code)fail(Error('worker '+code));});
  })));
  const rows=result.flatMap(r=>r.rows).sort((x,y)=>x.seed-y.seed||x.a.localeCompare(y.a)||x.b.localeCompare(y.b));
  const maps=result.flatMap(r=>r.maps).sort((x,y)=>x.seed-y.seed);
  save(split+'-maps',maps);
  for(const v of variants)for(const fix of split==='control'||split==='confirm'?[false,true]:[false]){
    const rs=rows.filter(r=>r.v===v&&r.fix===fix);save([split,v,fix?'fixed':'original'].join('-'),rs);
  }
  console.log(split,rows.length,'games',maps.filter(m=>m.available<2).length,'inapplicable maps');
}else{
  const {chunk,split,variants,setting}=workerData,rows=[],maps=[];
  const old=split==='explore'?Object.fromEntries(['A','B','C'].map(v=>[v,
    readFileSync(folder+'../results/'+v+'-dev.jsonl','utf8').trim().split('\n').map(JSON.parse)])):{};
  for(const seed of chunk){
    const map=createInitialState(CTF_CONFIG,seed).map,info=survey(map);
    const available=info.filter(c=>c.allowed).length;maps.push({seed,available,cells:info});
    for(const v of variants){
      if(v.endsWith('P')&&available<2)continue;
      for(const fix of split==='control'||split==='confirm'?[false,true]:[false]){
        const api=await rules(v,fix);
        const pairs=[['codex','codex']];
        if(seed-setting.start<setting.others){
          pairs.push(['codex','attacker'],['attacker','codex']);
          if(split!=='control')pairs.push(['attacker','attacker']);
        }
        for(const [a,b] of pairs){
          const r=play(api,v,fix,seed,a,b,info);
          if(old[v])assert.equal(r.hash,old[v].find(z=>z.seed===seed&&z.botA===a&&z.botB===b).hash);
          rows.push(r);
        }
      }
    }
  }
  parentPort.postMessage({rows,maps});
}
