import assert from 'node:assert/strict';
import {variant,policy} from '../../games/ctf/phase51/variants.ts';
import {roomConfig} from '../../games/ctf/playtest/rules.ts';
import {getCharacterView,slots} from '../../games/ctf/phase5/flags.ts';
const c=roomConfig('GM'),right={type:'move',direction:'right'},left={type:'move',direction:'left'},shot={type:'shoot',direction:'left'};
for(const v of process.argv.slice(2)){
 const e=variant(v),s=e.createInitialState(c,750501);
 s.characters[0].position={x:4,y:5};s.characters[1].position={x:6,y:5};
 s.flag={status:'onGround',position:{x:5,y:5}};
 if(s.second)s.second.flag={status:'onGround',position:{x:5,y:8}};
 const run=(x,a)=>e.resolveRound(x,a,c);
 const clash={A1:right,B1:left};
 let x=s;
 for(let i=0;i<4;i++)x=run(x,clash).state;
 const pickup=run(s,{A1:right,B1:shot});
 assert.deepEqual(pickup,run(s,{A1:right,B1:shot}));
 const carry=run(s,{A1:right}).state;
 const chased=run(carry,{A1:left,B1:shot});
 const stall=structuredClone(carry);stall.scores.A=2;
 let stalled=stall;
 for(let i=0;i<22;i++)stalled=run(stalled,{}).state;
 const gate=structuredClone(stall);gate.characters[0].position={x:1,y:5};gate.characters[1].position={x:2,y:5};
 const win=run(gate,{A1:left,B1:shot});
 assert.equal(win.state.result.winner,'A');
 const behavior=[];
 for(const kind of ['race','codex','attacker','trade']){
   const bot=policy(kind,'B1',c);
   behavior.push([kind,...[s,stall,gate].map(t=>bot(getCharacterView(t,'B1')))]);
 }
 let race=e.createInitialState(c,750501);
 const bots=['A1','B1'].map(id=>policy('race',id,c));
 for(let i=0;i<24&&!race.result;i++)race=run(race,Object.fromEntries(race.characters.map((p,i)=>[p.id,bots[i](getCharacterView(race,p.id))]))).state;
 console.log(JSON.stringify({v,clash:x.characters.map(c=>c.position),pickup:slots(pickup.state).map(f=>f.flag),chased:chased.state.flag,stall:stalled.flag,race:race.scores,behavior}));
}
