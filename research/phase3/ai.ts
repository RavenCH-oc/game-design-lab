import { DIRECTIONS, SHOT_DIRECTIONS, rangeInDirection, isInsideBoard, isWall, samePosition, scoringCells, shootRangeOf, step,
  type Action, type Character, type CtfConfig, type Direction, type GameMap, type Position, type PublicGameState } from './dist/core/index.ts';
import { createGeometry, type Geometry } from './dist/bots/codex/geometry.ts';
import { key, throwLanding } from './mechanics.ts';

export const mapVersion = (map: GameMap) => map.breakable?.map(key).join(';') ?? '';

export function wallTarget(state: PublicGameState, who: Character, dir: Direction, config: CtfConfig): Position | null {
  if (!state.map.breakable?.length || !who.position || who.overheated) return null;
  let p = who.position;
  const range = rangeInDirection(dir, shootRangeOf(who, config));
  for (let i = 0; i < range; i++) {
    p = step(p, dir);
    if (!isInsideBoard(p, state.map)) return null;
    if (isWall(p, state.map)) return state.map.breakable.find(w => samePosition(w, p)) ?? null;
    if (state.characters.some(c => c.id !== who.id && c.position && samePosition(c.position, p))) return null;
  }
  return null;
}

function threat(geo: Geometry, from: Character, p: Position, config: CtfConfig): boolean {
  return !!(from.position && !from.overheated &&
    geo.shotsFor(shootRangeOf(from, config))[geo.key(from.position)]![geo.key(p)]! >= 0);
}
const distance = (geo: Geometry, who: Character, p: Position) => who.position ?
  geo.distance(who.position,p,who.team) : 15 + who.respawnCountdown;

function home(geo: Geometry, state: PublicGameState, who: Character, p: Position, config: CtfConfig) {
  let d=999;
  for(const cell of scoringCells(who.team,state.map,config)) d=Math.min(d,geo.distance(p,cell,who.team));
  return d;
}
function exits(geo: Geometry,state:PublicGameState,who:Character,p:Position,other:Character,config:CtfConfig) {
  const current=home(geo,state,who,p,config);
  return DIRECTIONS.map((dir,i)=>({dir,i,p:step(p,dir)})).filter(q=>geo.canMove(p,q.i,who.team) &&
    home(geo,state,who,q.p,config)<current).map(q=>({...q,safe:!threat(geo,other,q.p,config) || q.p.x===state.map.spawnPoints[who.team].x}));
}

export function tacticalFlags(state: PublicGameState, me: Character, enemy: Character, geo: Geometry, config: CtfConfig): number {
  const flag=state.flag;
  if (config.throwFlag && flag.status==='onGround' && flag.thrownBy) {
    const tosser=flag.thrownBy===me.id?me:enemy, rival=tosser===me?enemy:me;
    const mine=distance(geo,tosser,flag.position), theirs=distance(geo,rival,flag.position);
    // 只為較有把握回收的旗保留持有價值。能交戰的加值取決於當前射線。
    const race=Math.max(0,Math.min(1,(theirs-mine+1)/3));
    const scoring=home(geo,state,tosser,flag.position,config);
    const gun=rival.position && !rival.invulnerableRoundsLeft && threat(geo,tosser,rival.position,config)?24:0;
    return (tosser===me?1:-1) * (race*Math.max(0,49-3.5*scoring-2*mine)+gun);
  }
  if (state.map.breakable && flag.status==='carried') {
    const holder=flag.carrierId===me.id?me:enemy, defender=holder===me?enemy:me;
    if(holder.position){
      const ways=exits(geo,state,holder,holder.position,defender,config);
      return (holder===me?1:-1)*2*ways.filter(q=>q.safe).length;
    }
  }
  return 0;
}

export function attackerThrow(state: PublicGameState, who: Character, config: CtfConfig): Action | null {
  if (!config.throwFlag || !who.position || who.overheated) return null;
  const enemy=state.characters.find(c=>c.team!==who.team);
  if (!enemy?.position) return null;
  const geo=createGeometry(state.map,config.shootRange);
  const from=who.position;
  if(exits(geo,state,who,from,enemy,config).some(q=>q.safe)) return null;
  if(!threat(geo,who,enemy.position,config) || threat(geo,enemy,from,config) || enemy.invulnerableRoundsLeft) return null;
  const choices=DIRECTIONS.flatMap(direction=>{
    const p=throwLanding(state,from,direction);
    if(!p || distance(geo,enemy,p)<=distance(geo,who,p) || threat(geo,enemy,p,config)) return [];
    return [{direction,home:home(geo,state,who,p,config)}];
  }).sort((a,b)=>a.home-b.home);
  return choices[0]?{type:'throwFlag',direction:choices[0].direction}:null;
}

export function attackerWall(state: PublicGameState, who: Character, config: CtfConfig): Action | null {
  if (!state.map.breakable?.length || !who.position) return null;
  const targets=SHOT_DIRECTIONS.flatMap(direction=>{
    const wall=wallTarget(state,who,direction,config);return wall?[{direction,wall}]:[];
  });
  if(!targets.length) return null;
  const other=state.characters.find(c=>c.team!==who.team);
  if(!other?.position) return null;
  const flag=state.flag;
  const target=flag.status==='onGround'?flag.position:flag.status==='announced'?flag.nextPosition:
    flag.status==='carried'?other.position:null;
  if(!target) return null;
  const geo=createGeometry(state.map,config.shootRange);
  let best:Action|null=null,bestGain=1;
  for(const {direction,wall} of targets){
    const improved=createGeometry({...state.map,walls:state.map.walls.filter(p=>!samePosition(p,wall))},config.shootRange);
    const gain=distance(geo,who,target)-distance(improved,who,target)-
      (distance(geo,other,target)-distance(improved,other,target))+
      Number(threat(improved,who,other.position,config))-Number(threat(improved,other,who.position,config));
    if(gain>bestGain){bestGain=gain;best={type:'shoot',direction};}
  }
  return best;
}
