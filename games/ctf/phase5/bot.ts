import {createGeometry,type Geometry} from '../playtest/dist/eight/bots/codex/geometry.ts';
import {legalActions} from '../phase4/bots.ts';
import {step, scoringCells, samePosition, shootRangeOf, SHOT_DIRECTIONS, fnv1a,
 type Character,type Position,type Action} from '../phase41/engine.ts';
import {ground,holding,slots} from './flags.ts';
import type {Bot,CtfConfig} from '../playtest/rules.ts';

// 四組共用。先比公開路程與賽點，再用可達落點、射線及碰撞評估這一步。
export function strategic(kind:string,id:string,config:CtfConfig,trace?:(goal:string)=>void):Bot {
  let geo:Geometry, previous='', lastPair='', repeats=0;

  let avoid='',until=0;
  return ({state:s})=>{
    const me=s.characters.find(c=>c.id===id)!, foe=s.characters.find(c=>c.id!==id)!;
    if(!me.position || s.result) return {type:'stay'};
    geo??=createGeometry(s.map,config.shootRange);
    const from=me.position, enemy=foe.position??s.map.spawnPoints[foe.team];
    const mine=holding(s,id), theirs=holding(s,foe.id);
    const legal=(c:Character)=>legalActions({...s,flag:holding(s,c.id)?.flag??s.flag},c,config,geo);
    const actions=legal(me);
    const hash=fnv1a(JSON.stringify([id,s.round,from,enemy]));
    if(kind==='random'){
      const walks=actions.filter(a=>a.type==='move'||a.type==='stay');
      return walks[hash%walks.length]!;
    }
    const dist=(p:Position,q:Position,c=me)=>geo.distance(p,q,c.team);
    const homes=(c:Character)=>scoringCells(c.team,s.map,config);
    const home=(p:Position,c:Character)=>Math.min(...homes(c).map(g=>dist(p,g,c)));
    const pair=JSON.stringify([from,enemy]);
    repeats=pair===lastPair ? repeats+1 : 0;
    lastPair=pair;
    const lead=s.scores[me.team]-s.scores[foe.team];
    const urgent=s.scores[foe.team]>=2 || s.phase==='overtime' || s.round>=195;
    const attack=kind==='attacker';
    const options:{name:string,p:Position,cost:number}[]=[];
    const add=(name:string,p:Position,cost:number)=>options.push({name,p,cost:cost+(previous && previous!==name?1.25:0)});
    const eta=home(enemy,foe);
    if(mine){
      for(const p of homes(me)) add('home',p,dist(from,p));
    } else {
      for(const {flag:f,flagId='F1'} of slots(s)){
        if(f.status!=='announced' && f.status!=='onGround') continue;
        const p=f.status==='onGround'?f.position:f.nextPosition;
        const d=dist(from,p)||2, other=dist(enemy,p,foe)+foe.respawnCountdown;
        const delay=f.status==='announced'?f.roundsLeft+1:0;
        const arrival=Math.max(d,delay)+home(p,me);
        const contested=!theirs && other<=d+1 && other<=3;
        const trade=theirs && arrival<=eta && (lead>0 || s.scores[me.team]>=2);
        if(contested && previous===flagId && repeats>=2){avoid=flagId;until=s.round+7}
        const pressure=avoid===flagId && s.round<until?15:contested?(me.hp<=1?4:1)+Math.min(12,repeats*4):0;
        add(flagId,p,arrival+pressure-(trade?5:0)+(theirs && urgent && arrival>eta?10:0));
      }
      if(theirs && kind!=='runner'){
        // 預截對手最短返家路徑，超出有效射擊時間就改比競速。
        for(const p of geo.cells){
          const t=dist(enemy,p,foe);
          if(t+home(p,foe)!==eta || t>=eta) continue;
          const d=dist(from,p);
          if(d>t+2 || d>eta+1) continue;
          add('intercept',p,d+2+(lead>0&&!urgent?6:0)-(urgent||lead<0?6:0)-(attack?2:0));
        }
      }
      if(!options.length) for(const p of s.map.safeFlagCells!){
        const bias=s.second?(s.second.flag.status==='hidden' && s.flag.status==='hidden' &&
          s.second.flag.roundsLeft<s.flag.roundsLeft?8:2):5;
        add('stage',p,dist(from,p)+Math.abs(p.y-bias));
      }
    }
    const goal=options.sort((a,b)=>a.cost-b.cost)[0]!;
    previous=goal.name;
    trace?.(previous);
    const landing=(a:Action,p:Position)=>a.type==='move'?step(p,a.direction):a.type==='moveShoot'?step(p,a.moveDirection):p;
    const hits=(a:Action,c:Character,p:Position)=>{
      if(!c.position) return false;
      if(a.type==='moveShoot'){
        const q=landing(a,c.position);
        return !ground(s,q)&&samePosition(step(q,a.shootDirection),p);
      }
      return a.type==='shoot' && geo.shotsFor(shootRangeOf(c,config))[geo.key(c.position)]![geo.key(p)]===SHOT_DIRECTIONS.indexOf(a.direction);
    };
    const replies=legal(foe);
    const moves=replies.filter(a=>a.type==='move'||a.type==='stay');
    const choices=moves.map(a=>landing(a,enemy));
    const weights=choices.map(p=>theirs && home(p,foe)<eta?5:ground(s,p)&&!samePosition(p,enemy)?3+Math.min(2,repeats):1);
    let best=-Infinity, chosen:Action={type:'stay'};
    for(const a of actions){
      if(a.type==='dropFlag'||kind==='runner' && (a.type==='shoot'||a.type==='moveShoot')) continue;
      const p=landing(a,from);
      const moved=p!==from;
      const pickup=moved&&!mine&&ground(s,p);
      const scoring=(mine||pickup)&&home(p,me)===0;
      let value=-3*(mine?home(p,me):dist(p,goal.p));
      if(pickup && !(pickup.flagId===avoid && s.round<until && goal.name!==avoid)) value+=10;
      if(scoring) value+=100;
      if(moved && foe.position && samePosition(p,enemy)) value-=6;
      if(moved && foe.position && choices.some(q=>samePosition(q,p))){
        const priority=s.collisionPriority && (config.contest==='emptyCell'||(ground(s,p)&&!mine&&!theirs));
        value-=priority?s.collisionPriority===me.team?0:20:1+Math.min(4,repeats);
      }
      if(!scoring&&!me.invulnerableRoundsLeft&&replies.some(r=>hits(r,foe,p)))
        value-=mine||me.hp===1?4:1.4;
      if(a.type==='shoot'||a.type==='moveShoot'){
        let benefit=0;
        if(foe.position && !foe.invulnerableRoundsLeft) choices.forEach((q,i)=>{
          if(hits(a,me,q)&&!(theirs&&home(q,foe)===0)) benefit+=weights[i]!;
        });
        if(avoid && s.round<until && goal.name!==avoid && !theirs && !mine && dist(p,goal.p)>=dist(from,goal.p)) continue;
        value+=benefit*(theirs?6:attack?4:2.5)-(a.type==='moveShoot'?1.6:0.6);
        if(!benefit) continue;
      }
      if(!moved&&a.type==='stay') value-=repeats?3:0.2;
      if(goal.name.startsWith('F') && samePosition(p,goal.p)&&!pickup) value-=5;
      value+=fnv1a(hash+JSON.stringify(a))/2**32*0.15;
      if(value>best){best=value;chosen=a}
    }

    return chosen;
  };
}
