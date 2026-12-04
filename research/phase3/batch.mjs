import {Worker,isMainThread,workerData,parentPort} from 'node:worker_threads';
import {writeFileSync,mkdirSync,readFileSync,renameSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {play,dir,variants,core,configFor} from './game.mjs';

if(isMainThread){
  const [split='explore', workers='8']=process.argv.slice(2);
  assert(['explore','formal'].includes(split));
  const seeds=split==='formal'?Array.from({length:128},(_,i)=>571001+i):
    [...Array.from({length:16},(_,i)=>71001+i),91023,91081,271008,271040,271072,271075,271084];
  const batches=Array.from({length:Number(workers)},()=>[]);
  const rejected=[];
  for(const [i,seed] of seeds.entries()){
    try{core.createInitialState(configFor('EP'),seed);}
    catch(error){if(error.message!=='P 不適用')throw error;rejected.push({seed,reason:error.message});continue;}
    batches[i%batches.length].push({seed,others:split==='explore'||i<64});
  }
  mkdirSync(dir+'raw',{recursive:true});
  writeFileSync(dir+'raw/'+split+'-seeds.json',JSON.stringify({seeds,rejected},null,2)+'\n');
  const grouped=await Promise.all(batches.map((seeds,i)=>new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:{seeds,split}});
    worker.once('message',x=>{console.log(split,'worker',i+1,'games',x.length);resolve(x);});
    worker.once('error',reject);
    worker.once('exit',code=>{if(code)reject(Error('worker '+code));});
  })));
  const games=grouped.flat();
  for(const v of variants){
    const ms=games.filter(r=>r.v===v).sort((a,b)=>a.seed-b.seed||a.a.localeCompare(b.a)||a.b.localeCompare(b.b));
    const filename=dir+'raw/'+split+'-'+v+'.jsonl.gz';
    writeFileSync(filename+'.tmp',gzipSync(ms.map(r=>JSON.stringify(r)).join('\n')+'\n'));
    renameSync(filename+'.tmp',filename);
  }
  console.log(split,games.length,'對局',rejected.length,'張不適用');
}else{
  const {seeds}=workerData, rows=[];
  for(const {seed,others} of seeds){
    const pairs=[['codex','codex']];
    if(others)pairs.push(['codex','attacker'],['attacker','codex'],['attacker','attacker']);
    for(const [a,b] of pairs)for(const v of variants){
      const row=play(v,seed,a,b);
      assert.equal(row.invalid+row.terrain,0,[v,seed,a,b].join('/'));
      rows.push(row);
    }
  }
  parentPort.postMessage(rows);
}
