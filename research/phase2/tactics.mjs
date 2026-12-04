import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {rules,folder} from './game.mjs';
const {core,config,createMatchBots}=await rules('A');
const move=direction=>({type:'move',direction}),shoot=direction=>({type:'shoot',direction});
const cases=[
  {seed:71001,r:110,pick:'down',predict:'down',around:'left',challenge:move('up')},
  {seed:91023,r:51,pick:'up',predict:'right',around:'left',challenge:shoot('left')}
];
const results=[];
for(const c of cases){
  const [, ...trace]=readFileSync(folder+'../results/trace-A-'+c.seed+'-codex-codex.jsonl','utf8').trim().split('\n').map(JSON.parse);
  for(const rival of [trace[c.r-1].actions.B1,c.challenge]){
    for(const [name,choice] of [['搶旗',move(c.pick)],['等待',{type:'stay'}],['預射',shoot(c.predict)],['繞路',move(c.around)]]){
      let s=core.createInitialState(config,c.seed);
      const bots=createMatchBots('codex','codex',c.seed,config);
      const rounds=[];
      for(let r=1;r<=c.r+5;r++){
        const acts={};for(const who of s.characters)if(who.position)acts[who.id]=bots[who.id](core.getCharacterView(s,who.id));
        if(r<c.r)assert.deepEqual(acts,trace[r-1].actions);
        if(r===c.r){acts.A1=choice;acts.B1=rival;}
        const {state,events}=core.resolveRound(s,acts,config);s=state;
        if(r>=c.r)rounds.push({r,acts,events,flag:s.flag,scores:s.scores,hp:s.characters.map(c=>c.hp)});
      }
      assert(!rounds[0].events.some(e=>e.type==='invalidAction'||['wall','outOfBounds','enemySpawn'].includes(e.reason)));
      results.push({seed:c.seed,r:c.r,name,rival,rounds});
    }
  }
}
writeFileSync(folder+'raw/tactics.json',JSON.stringify(results,null,1)+'\n');
