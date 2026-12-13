import assert from 'node:assert/strict';
import fs from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {engineFor} from '../../games/ctf/playtest/engine.ts';
import {roomConfig} from '../../games/ctf/playtest/rules.ts';
import {dualMap,slots,getCharacterView,toPublicState} from '../../games/ctf/phase5/flags.ts';
import {strategic} from '../../games/ctf/phase5/bot.ts';
import {DUAL_REPLAY_VERSION,MOBILITY_REPLAY_VERSION} from '../../server/replay.ts';

const gate=process.argv[2], path=name=>new URL(name,import.meta.url);
assert(gate);
for(let i=0;!fs.existsSync(gate)&&i<200;i++)await wait(50);
const run=JSON.parse(fs.readFileSync(gate,'utf8').replace(/^\uFEFF/,''));
assert.equal(run.pid,process.pid);
const write=(name,x)=>fs.writeFileSync(path(name),JSON.stringify(x)+'\n',{flag:'wx'});
try{
  fs.mkdirSync(path('replays/'),{recursive:true});
  write('raw/execution.json',run);
  const maps=Array.from({length:12},(_,i)=>dualMap(750501+i));
  write('raw/maps.json',maps);
  let count=0;
  for(const {seed,map} of maps) for(const rules of ['G','GM','GF','GMF']){
    const config=roomConfig(rules),e=engineFor(rules);
    for(const [a,b] of seed<750509?[['codex','codex']]:[['codex','attacker'],['attacker','codex']]){
      let s=e.createInitialState(config,seed,map);
      assert.deepEqual(s.map.walls,map.walls);
      const initial=toPublicState(s),rounds=[],log=[],goals={};
      const bots=[a,b].map((kind,i)=>strategic(kind,s.characters[i].id,config,g=>goals[i]=g));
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
        rounds.push({round:s.round,actions,events,state:toPublicState(s)});
        log.push([actions,goals[0],goals[1]]);
      }
      const id=[rules,seed,a,b].join('-');
      const {scores,knockdowns,result}=s;
      const player=botId=>({botId,nickname:botId,botVersion:'phase5-1'});
      if([750501,750509].includes(seed)&&a==='codex')write('replays/'+id+'.json',{
        version:s.second?DUAL_REPLAY_VERSION:MOBILITY_REPLAY_VERSION,id,seed,rules,config,map:initial.map,
        initial,players:{A:player(a),B:player(b)},rounds,roundCount:s.round,scores,knockdowns,result,status:'finished'});
      fs.appendFileSync(path('raw/matches.jsonl'),JSON.stringify({id,seed,rules,a,b,scores,knockdowns,result,log})+'\n');
      fs.appendFileSync(path('raw/progress.log'),++count+' '+id+' '+s.round+'\n');
    }
  }
  assert.equal(count,64);
}catch(err){fs.writeFileSync(path('raw/run-error.log'),err.stack);throw err}
