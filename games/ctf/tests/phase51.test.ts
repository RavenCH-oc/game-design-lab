import {it,expect} from 'vitest';
import {scenarioOpening} from '../../../server/scenarios.ts';
import {engineFor} from '../playtest/engine.ts';
import {roomConfig,type GameState,type Action} from '../playtest/rules.ts';
import {getCharacterView} from '../phase5/flags.ts';

const e=engineFor('GS'), c=roomConfig('GS');
const shot={type:'shoot',direction:'right'} as const;
const right={type:'move',direction:'right'} as const;
const fire={type:'moveShoot',moveDirection:'left',shootDirection:'left'} as const;
const run=(s:GameState,A1:Action=shot,B1:Action=right)=>e.resolveRound(s,{A1,B1},c);
it('命中後奪旗，走出射線、主動放旗及無敵均不轉移',()=>{
  const s=scenarioOpening('steal-chase');
  const out=run(s);
  expect(out).toEqual(run(s));
  expect(out.state.flag).toEqual({status:'carried',carrierId:'A1'});
  expect(run(s,shot,{type:'move',direction:'up'}).state.flag).toEqual(s.flag);
  expect(run(s,shot,{type:'dropFlag'}).state.flag.status).toBe('onGround');
  s.characters[1]!.invulnerableRoundsLeft=1;
  expect(run(s).state.flag).toEqual(s.flag);
});
it('預射者取得剛被撿起的旗，移射冷卻照算',()=>{
  const s=scenarioOpening('steal-risk');
  const out=run(s,right,fire);
  expect(out.state.characters[1]!.moveShootCooling).toBe(true);
  expect(out.state.flag).toEqual({status:'carried',carrierId:'B1'});
  expect(out.events.flatMap(x=>x.type==='flagPickedUp'?[x.characterId]:[])).toEqual(['A1','B1']);
});
it('擊倒與閒置邊界只發生一次轉移，得分排截旗要等下一步',()=>{
  const s=scenarioOpening('steal-chase');
  s.flagIdleRounds=19;
  s.characters[0]!.position={x:0,y:5};
  s.characters[1]!.position={x:1,y:5};
  s.characters[1]!.hp=1;
  const out=run(s);
  expect(out.events.some(x=>x.type==='flagRerolled')).toBe(false);
  expect(out.state.characters[1]!.position).toBeNull();
  expect(out.state.scores.A).toBe(1);
  expect(run(out.state,{type:'stay'}).state.scores.A).toBe(2);
  expect(run(scenarioOpening('steal-line')).state.result?.winner).toBe('B');
});
it('新模式不改 GM，同一公開視野四類腳本合法',()=>{
  const s=scenarioOpening('steal-chase');
  const view=getCharacterView(s,'A1');
  expect(JSON.stringify(view)).not.toMatch(/seed|rng/i);
  for(const id of ['runner','random','attacker','codex']){
    const a=e.createBot(id,s.seed,'A1',c)(view);
    expect(run(s,a).events.some(x=>x.type==='invalidAction')).toBe(false);
  }
  expect(engineFor('GM').resolveRound(s,{A1:shot,B1:right},roomConfig('GM')).state.flag.status).toBe('onGround');
});
