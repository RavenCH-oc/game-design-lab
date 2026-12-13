import {expect,it} from 'vitest';
import {fixture} from '../phase5/tactics.ts';
import {initialDual,resolveDual,getCharacterView,slots,holding} from '../phase5/engine.ts';
import {roomConfig,type GameState} from '../playtest/rules.ts';
import {strategic} from '../phase5/bot.ts';
import type {ActionMap} from '../phase41/engine.ts';
import {toPublicState as oldView} from '../core/index.ts';
const cfg=roomConfig('GMF');
const fresh=()=>initialDual(cfg,750501);
const step=(s:GameState,a:ActionMap={})=>resolveDual(s,a,cfg).state;
const both={A1:{type:'move',direction:'left'},B1:{type:'move',direction:'right'}} as const;
const right={type:'move',direction:'right'} as const;
const ms={type:'moveShoot',moveDirection:'right',shootDirection:'right'} as const;
const clash={A1:right,B1:{type:'move',direction:'left'}} as const;
it('雙旗時間與決定性、各自抽位、固定地圖驗證',()=>{
  let s=fresh();
  expect(()=>initialDual(cfg,1,{...s.map,walls:[]})).toThrow();
  expect(JSON.stringify(oldView(s))).not.toMatch(/seed|rng/i);
  expect(s.rngState).not.toBe(s.secondRng);
  for(let i=1;i<=10;i++){
    expect(s.flag.status).toBe(i<3?'hidden':i<5?'announced':'onGround');
    expect(s.second!.flag.status).toBe(i<8?'hidden':i<10?'announced':'onGround');
    const out=resolveDual(s,{},cfg);
    expect(out).toEqual(resolveDual(s,{},cfg));
    s=out.state;
  }
  expect(s.lastFlagSpawn!.y).toBeLessThan(4);
  expect(s.second!.lastFlagSpawn!.y).toBeGreaterThan(6);
  s.flagIdleRounds=19;
  const t=step(s);
  expect(t.flag.status).toBe('hidden');
  expect(t.second!.flagIdleRounds).toBe(s.second!.flagIdleRounds+1);
  expect(t.secondRng).toBe(s.secondRng);
});
it('暫時占用延後不抽，清空後才公告，已預告位置不改',()=>{
  const s=fixture('five-switch');
  s.flag={status:'hidden',roundsLeft:1};
  s.second!.flag={status:'onGround',position:{x:5,y:2}};
  const t=step(s);
  expect(t.rngState).toBe(s.rngState);
  expect(t.flag).toEqual(s.flag);
  t.second!.flag={status:'carried',carrierId:'A1'};
  t.characters[0]!.position={x:5,y:2};
  const u=step(t);
  expect(u.flag).toMatchObject({status:'announced',nextPosition:{x:5,y:2}});
  const v=step(step(u,{A1:{type:'dropFlag'}}));
  expect(v.flag).toEqual(v.second!.flag);
  expect(v.flag.status).toBe('onGround');
});
it('同時拾取、移射取消、雙放與持旗禁射',()=>{
  const s=fixture('five-switch');
  s.characters[1]!.position={x:6,y:8};
  const t=step(s,{A1:ms,B1:{...ms,moveDirection:'left'}});
  expect(holding(t,'A1')?.flagId).toBe('F1');
  expect(holding(t,'B1')?.flagId).toBe('F2');
  expect(t.characters.some(c=>c.moveShootCooling)).toBeFalsy();
  expect(resolveDual(t,{A1:ms,B1:{type:'shoot',direction:'left'}},cfg).events.filter(e=>e.type==='invalidAction')).toHaveLength(2);
  const u=step(t,{A1:{type:'dropFlag'},B1:{type:'dropFlag'}});
  expect(slots(u).every(f=>f.flag.status==='onGround')).toBe(true);
});
it('持旗經過另一旗中彈重疊、踏入只取 α',()=>{
  const s=fixture('five-stack');
  s.second!.flag={status:'carried',carrierId:'A1'};
  const t=step(s,{A1:right,B1:{type:'shoot',direction:'left'}});
  expect(t.second!.flag).toEqual(t.flag);
  const v=step(step(t,{A1:both.A1}),{A1:ms});
  expect(holding(v,'A1')?.flagId).toBe('F1');
  expect(v.second!.flag.status).toBe('onGround');
});
it('MC3 只在都有容量時轉移，MC2 不受容量影響',()=>{
  const s=fixture('five-stack');
  s.characters[1]!.position={x:6,y:5};
  s.collisionPriority='B';
  const act=()=>resolveDual(s,clash,{...cfg,contest:'groundFlag'});
  expect(act().events.filter(e=>e.type==='collisionPriorityUsed')).toHaveLength(1);
  expect(act().state.collisionPriority).toBe('A');
  expect(holding(act().state,'B1')?.flagId).toBe('F1');
  s.second!.flag={status:'carried',carrierId:'A1'};
  expect(act().state.collisionPriority).toBe('B');
  expect(resolveDual(s,clash,{...cfg,contest:'emptyCell'}).state.collisionPriority).toBe('A');
});
it('20 回合雙得分、3 比 3、同抽與 4 分決勝',()=>{
  const s=fixture('five-tie');
  const {state:t,events}=resolveDual(s,both,cfg);
  expect(t.result).toBeNull();
  expect(events.filter(e=>e.type==='scored').map(e=>[e.flagId,e.scores])).toEqual([['F1',{A:3,B:3}],['F2',{A:3,B:3}]]);
  const u=resolveDual(step(t),{},cfg);
  expect(u.events.map(e=>e.flagId)).toEqual(['F1','F2']);
  expect(slots(step(step(u.state))).every(f=>f.flag.status==='onGround')).toBe(true);
  t.flag={status:'carried',carrierId:'A1'};
  expect(step(t).scores.A).toBe(4);
  expect(step(t).result?.winner).toBe('A');
  const single=step(s,{A1:both.A1});
  expect(single.second!.flag).toEqual(s.second!.flag);
  expect(single.secondRng).toBe(s.secondRng);
});
it('200 擊倒比較、延長雙得分、250 平局與得分優先',()=>{
  const s=fixture('five-tie');
  s.round=199;
  s.knockdowns.B=1;
  expect(step(s,both).result?.winner).toBe('B');
  s.knockdowns.A=1;
  const t=step(s);
  expect(t.phase).toBe('overtime');
  expect(step(t,both).result).toBeNull();
  t.round=249;
  expect(step(t,both).result?.reason).toBe('draw');
  t.second!.flag={status:'hidden',roundsLeft:1};
  t.characters[1]!.position={x:2,y:1};
  t.characters[0]!.hp=1;
  const v=step(t,{A1:both.A1,B1:{type:'shoot',direction:'left'}});
  expect(v.knockdowns.B).toBe(2);
  expect(v.result).toEqual({winner:'A',reason:'overtimeScore'});
});
it('公開決策與合法動作、追擊、交換、轉點',()=>{
  for(const kind of ['codex','attacker','runner','random']){
    for(const scene of ['five-race','five-stop','five-switch','five-trade','five-tie','five-stack'] as const){
      const s=fixture(scene),goals:string[]=[];
      const bot=strategic(kind,'A1',cfg,g=>goals.push(g));
      const view=getCharacterView(s,'A1');
      expect(JSON.stringify(view)).not.toMatch(/seed|rng/i);
      const action=bot(view);
      if(action.type==='throwFlag') throw Error('非法投旗');
      expect(resolveDual(s,{A1:action},cfg).events.some(e=>e.type==='invalidAction')).toBe(false);
      if(kind==='codex'||kind==='attacker'){
        if(scene==='five-stop') expect(goals[0]).toBe('intercept');
        if(scene==='five-race') expect(goals[0]).toBe('F2');
        if(scene==='five-trade'||scene==='five-tie') expect(action).toEqual(both.A1);
        if(scene==='five-switch'){
          for(let i=0;i<3;i++){s.round++;bot(getCharacterView(s,'A1'))}
          expect(goals).toContain('F2');
        }
      }
    }
  }
});

it('兩隊隔區各送兩次，無需直接交戰，落後者仍可能輸掉交換',()=>{
  let s=fixture('five-trade');
  s.scores={A:1,B:0};
  s.lastFlagSpawn={x:5,y:2};
  s.second!.lastFlagSpawn={x:5,y:9};
  for(let i=0;i<2;i++){
    const out=resolveDual(s,both,cfg);
    expect(out.events.filter(e=>e.type==='scored')).toHaveLength(2);
    expect(out.events.some(e=>e.type==='shot')).toBe(false);
    if(!i){
      s=out.state;
      for(let j=0;j<5;j++)s=step(s,clash);
      expect(holding(s,'A1')?.flagId).toBe('F1');
      expect(holding(s,'B1')?.flagId).toBe('F2');
      for(let j=0;j<4;j++)s=step(s,both);
    }else expect(out.state.result?.winner).toBe('A');
  }
});
it('第二旗持有者得分與閒置分離，角色不因生成自動拾旗',()=>{
  const s=fixture('five-race');
  s.characters[0]!.position={x:5,y:8};
  s.second!.flag={status:'announced',roundsLeft:1,nextPosition:{x:5,y:8}};
  s.flagIdleRounds=20;
  const t=step(step(s));
  expect(t.second!.flag.status).toBe('onGround');
  expect(t.flag.status).toBe('carried');
  t.second!.flag={status:'carried',carrierId:'A1'};
  t.characters[0]!.position={x:0,y:8};
  const u=step(t);
  expect(u.flag).toEqual(t.flag);
  expect(u.scores.A).toBe(1);
  expect(u.second!.flag).toEqual({status:'hidden',roundsLeft:2});
});
