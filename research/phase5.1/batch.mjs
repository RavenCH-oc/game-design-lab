import {Worker,isMainThread,workerData} from 'node:worker_threads';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {engineFor} from '../../games/ctf/playtest/engine.ts';
import {roomConfig} from '../../games/ctf/playtest/rules.ts';
import {dualMap,slots,getCharacterView,toPublicState} from '../../games/ctf/phase5/flags.ts';
import {variant,policy,counter} from '../../games/ctf/phase51/variants.ts';
const path=name=>new URL(name,import.meta.url);
const [group,...variants]=process.argv.slice(2);
const hold=group==='hold',start=hold?851101:851001;
const dir=group+'/';
if(isMainThread){
 fs.mkdirSync(path(dir));
 const tasks=[];
 for(const rules of variants)for(let i=0;i<(group==='stress'?4:hold?24:12);i++){
   const j=group==='stress'?0:i-(hold?16:8),enemy=group==='stress'?'counter':['race','race','attacker','trade'][hold?Math.floor(j/2):j];
   for(const [a,b] of j<0?[['codex','codex']]:[['codex',enemy],[enemy,'codex']])
     tasks.push({rules,seed:start+i,a,b,id:[rules,start+i,a,b].join('-')});
 }
 const record=(name,value)=>fs.writeFileSync(path(dir+name+'.json'),JSON.stringify(value)+'\n');
 record('plan',tasks);
 const t=performance.now();
 const status=await Promise.all(Array.from({length:4},(_,i)=>new Promise(done=>{
   const w=new Worker(new URL(import.meta.url),{workerData:tasks.filter((_,k)=>k%4===i),argv:[group]});
   const timer=setTimeout(()=>w.terminate(),120000);
   w.on('error',err=>record('error'+i,err.stack));
   w.on('exit',code=>{clearTimeout(timer);done(code)});
 })));
 const missing=tasks.filter(x=>!fs.existsSync(path(dir+x.id+'.json')));
 const audit={status,expected:tasks.length,completed:tasks.length-missing.length,missing,ms:performance.now()-t};
 record('audit',audit);console.log(audit);assert(!missing.length&&status.every(x=>!x));
}else for(const {seed,rules,a,b,id} of workerData){
 try{
 const {map}=dualMap(seed);
 const config=roomConfig(rules==='GMF'?'GMF':'GM'),e=['GM','GMF'].includes(rules)?engineFor(rules):variant(rules);
 // 沿用 Phase 5 的逐回決策與不變量檢查。
 let s=e.createInitialState(config,seed,map);
      assert.deepEqual(s.map.walls,map.walls);
      const log=[],goals={};
      const bots=[a,b].map((kind,i)=>kind==='counter'?counter(rules,s.characters[i].id,config,g=>goals[i]=g):policy(kind,s.characters[i].id,config,g=>goals[i]=g));
      while(!s.result){
        const actions={};
        s.characters.forEach((c,i)=>{
          goals[i]='down';
          if(c.position)actions[c.id]=bots[i](getCharacterView(s,c.id));
        });
        const {state,events}=e.resolveRound(s,actions,config);
        assert(!events.some(x=>x.type==='invalidAction'));
        const carriers=slots(state).filter(f=>f.flag.status==='carried').map(f=>f.flag.carrierId);
        assert.equal(new Set(carriers).size,carriers.length);
        assert(carriers.every(id=>state.characters.some(c=>c.id===id&&c.position)));
        if(s.second)assert(events.every(x=>!/^flag|^scored/.test(x.type)||x.flagId));
        s=state;

        log.push([actions,goals[0],goals[1]]);
      }

      const {scores,knockdowns,result}=s;

 fs.writeFileSync(path(dir+id+'.json'),JSON.stringify({id,seed,rules,a,b,scores,knockdowns,result,log})+'\n',{flag:'wx'});
 }catch(err){fs.writeFileSync(path(dir+id+'.error'),err.stack)}
}
