import {createPhase4State,resolveRound,type ActionMap,type Position,DIRECTIONS,step} from '../phase4/engine.ts';
import {initialDual,resolveDual,slots,holding} from '../phase5/engine.ts';
import {strategic} from '../phase5/bot.ts';
import {createGeometry,type Geometry} from '../playtest/dist/eight/bots/codex/geometry.ts';
import type {GameState,GameMap,CtfConfig,Bot} from '../playtest/rules.ts';

export function variant(v:string){
  return {
    createInitialState(c:CtfConfig,seed:number,map?:GameMap){
      if(v!=='GX')return createPhase4State('GM',seed,map);
      const s=initialDual(c,seed,map);
      s.second!.flag={status:'hidden',roundsLeft:2};
      return s;
    },
    resolveRound(s:GameState,a:ActionMap,c:CtfConfig){
      if(v==='GS'||v==='GC'){
        // 射擊在計分之後。成功奪旗要等到下一回合才能得分。
        const out=resolveRound(s,a,v==='GC' ? {...c,dropFlagWhenHit:s.flag.status==='carried'} : c);
        const drop=out.events.findIndex(e=>e.type==='flagDropped' && e.reason!=='dropped');
        if(drop>=0){
          const hit=out.events.find(e=>e.type==='damaged');
          const shooter=out.state.characters.find(p=>hit?.type==='damaged' && p.id===hit.byId);
          if(shooter?.position){
            out.state.flag={status:'carried',carrierId:shooter.id};
            out.state.flagIdleRounds=0;
            out.events=out.events.filter(e=>e.type!=='flagRerolled');
            out.events.splice(drop+1,0,{type:'flagPickedUp',characterId:shooter.id,position:{...shooter.position}});
          }
        }
        return out;
      }
      if(v!=='GX')return resolveRound(s,a,{...c,dropFlagWhenHit:s.flag.status==='carried'});
      const out=resolveDual(s,a,c);
      const flags=slots(out.state);
      if(out.events.some(e=>e.type==='flagPickedUp')){
        for(const f of flags)if(f.flag.status==='onGround'&&!out.events.some(e=>e.type==='flagPickedUp'&&e.flagId===f.flagId)){
          f.flag={status:'hidden',roundsLeft:2};
          f.flagIdleRounds=0;
        }
      }
      for(const f of flags)if(f.flag.status==='hidden' && flags.some(g=>g.flag.status==='carried'||g.flag.status==='onGround'))
        f.flag.roundsLeft=2;
      return out;
    }
  };
}

// 純跑不讀敵方位置與血量。比分腳本領先時只跑，否則偏攔截。
export function policy(kind:string,id:string,c:CtfConfig,trace?:(g:string)=>void):Bot{
  const base=strategic(kind==='trade'?'attacker':kind,id,c,trace);
  let geo:Geometry;
  return view=>{
    const s=view.state,me=s.characters.find(x=>x.id===id)!;
    if(kind!=='race' && !(kind==='trade' && s.scores[me.team]>s.scores[me.team==='A'?'B':'A']))return base(view);
    if(!me.position)return {type:'stay'};
    geo??=createGeometry(s.map,2);
    const from=me.position;
    const distance=(p:Position,q:Position)=>geo.distance(p,q,me.team);
    const targets=slots(s).flatMap(({flag:f,flagId})=>f.status==='onGround'||f.status==='announced'?
      [{p:f.status==='onGround'?f.position:f.nextPosition,g:flagId??'F1'}]:[]);
    const home=holding(s,id);
    const goals=home?geo.cells.filter(p=>p.x===s.map.spawnPoints[me.team].x).map(p=>({p,g:'home'})):
      targets.length?targets:s.map.safeFlagCells!.map(p=>({p,g:'stage'}));
    const goal=goals.sort((a,b)=>distance(from,a.p)-distance(from,b.p))[0]!;
    trace?.(goal.g);
    const direction=DIRECTIONS.filter((_,i)=>geo.canMove(from,i,me.team))
      .sort((a,b)=>distance(step(from,a),goal.p)-distance(step(from,b),goal.p))[0]!;
    return {type:'move',direction};
  };
}

// 專項對手。僅在雙方一步都可踏入同一旗格時，依命中轉移規則決策。
export function counter(v:string,id:string,c:CtfConfig,trace?:(g:string)=>void):Bot {
  const normal=policy('codex',id,c,trace);
  return view=>{
    const {state:s}=view;
    const me=s.characters.find(x=>x.id===id)!,enemy=s.characters.find(x=>x.id!==id)!;
    const f=s.flag;
    if(me.position&&enemy.position&&f.status==='onGround'){
      const adjacent=(p:Position)=>Math.abs(p.x-f.position.x)+Math.abs(p.y-f.position.y)===1;
      const direction=DIRECTIONS.find(d=>{const q=step(me.position!,d);return q.x===f.position.x&&q.y===f.position.y});
      if(direction && adjacent(enemy.position) && s.round%3!==0){
        trace?.('F1');
        if(v==='GC'&&me.hp>c.shotDamage)return {type:'move',direction};
        if(!me.moveShootCooling&&!me.overheated&&!enemy.invulnerableRoundsLeft)return {type:'shoot',direction};
      }
    }
    return normal(view);
  };
}
