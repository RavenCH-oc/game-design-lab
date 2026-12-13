import { DUAL_SCENARIOS } from '../playtest/scenarioList.ts';
import { roomConfig } from '../playtest/rules.ts';
import { initialDual } from './flags.ts';

export function fixture(id:keyof typeof DUAL_SCENARIOS){
  const {rules,seed}=DUAL_SCENARIOS[id];
  const s=initialDual(roomConfig(rules),seed);
  s.round=19;
  const b=s.second!;
  s.lastFlagSpawn={x:5,y:1};
  b.lastFlagSpawn={x:5,y:8};
  s.flag={status:'onGround',position:{x:5,y:1}};
  b.flag={status:'onGround',position:{x:5,y:8}};
  function place(x:number,y:number,u:number,v:number){
    s.characters[0]!.position={x,y};
    s.characters[1]!.position={x:u,y:v};
  }
  switch(id){
    case 'five-switch': place(4,1,6,1); break;
    case 'five-race':
      place(4,8,8,1);
      s.flag={status:'carried',carrierId:'B1'};
      break;
    case 'five-stop':
      place(7,2,6,2);
      s.flag={status:'carried',carrierId:'B1'};
      s.scores.B=2;
      break;
    case 'five-trade': case 'five-tie':
      place(1,1,9,8);
      s.flag={status:'carried',carrierId:'A1'};
      b.flag={status:'carried',carrierId:'B1'};
      s.scores={A:2,B:id==='five-tie'?2:1};
      break;
    case 'five-stack':
      place(4,5,7,5);
      s.flag={status:'onGround',position:{x:5,y:5}};
      b.flag=structuredClone(s.flag);
  }
  return s;
}
