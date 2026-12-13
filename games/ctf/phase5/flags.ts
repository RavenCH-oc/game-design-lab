import { toPublicState as publicCopy, createInitialState, fnv1a, nextRandom, pickIndex, samePosition, allOpenCellsConnected,
  type GameMap, type Position, type CtfConfig } from '../phase41/engine.ts';
import { generatePillarMap, PILLARS } from '../phase4/pillars.ts';
import type { GameState, PublicGameState, GameEvent } from '../playtest/rules.ts';

const zone = (p: Position, first: boolean) => p.x === 5 && (first ? p.y <= 3 : p.y >= 7);
function enough(points: Position[]) {
  return [true,false].every(first => points.filter(p => zone(p, first)).length >= 2);
}
export function dualMap(seed: number) {
  for (let retries = 0; retries < PILLARS.maxDraws; retries++) {
    const mapSeed = retries ? fnv1a('phase5:map:'+seed+':'+retries) : seed;
    const {map,flagRoutes} = generatePillarMap(mapSeed);
    if (enough(flagRoutes.filter(c => c.allowed))) return {seed,mapSeed,retries,map};
  }
  throw new RangeError('雙旗地圖重抽失敗 '+seed);
}
export function initialDual(config: CtfConfig, seed: number, fixed?: GameMap): GameState {
  if(config.contest==='shortShot' || config.resetOnScore) throw new RangeError('雙旗不支援此設定');
  const map = fixed ?? dualMap(seed).map;
  const {width,height,spawnPoints,walls} = map;
  if (width !== 11 || height !== 11 || spawnPoints.A.x !== 0 || spawnPoints.B.x !== 10 ||
    spawnPoints.A.y !== 5 || spawnPoints.B.y !== 5 || walls.length < 8 || walls.length > 12 ||
    walls.some(({x,y},i) => !Number.isInteger(x) || !Number.isInteger(y) || x<0 || y<0 || x>10 || y>10 ||
      !walls.some(w=>w.x===10-x && w.y===y) ||
      walls.some((w,j)=>j!==i && Math.abs(w.x-x)+Math.abs(w.y-y)<3) ||
      Object.values(spawnPoints).some(s=>Math.max(Math.abs(s.x-x),Math.abs(s.y-y))<=PILLARS.spawnClearance)) ||
    !allOpenCellsConnected(map)) throw new RangeError('固定圖不符合 G 柱子條件');
  const state = createInitialState(config,seed,map);
  if (!enough(state.map.safeFlagCells!)) throw new RangeError('雙旗上下區各需兩個 P 旗點');
  return {...state,flagId:'F1',rngState:fnv1a('phase5:F1:'+seed),secondRng:fnv1a('phase5:F2:'+seed),
    second:{flagId:'F2',flag:{status:'hidden',roundsLeft:7},lastFlagSpawn:null,flagIdleRounds:0}};
}
export function toPublicState(s: GameState): PublicGameState {
  return publicCopy(s);
}
export const getCharacterView = (s: GameState,selfId:string) => ({state:toPublicState(s),selfId});
export const slots = (s: PublicGameState) => s.second ? [s,s.second] : [s];
export const holding = (s: PublicGameState,id:string) => slots(s).find(f=>f.flag.status==='carried' && f.flag.carrierId===id);
export const ground = (s: PublicGameState,p:Position) => slots(s).find(f=>f.flag.status==='onGround' && samePosition(f.flag.position,p));

export function tick(s:GameState,config:CtfConfig,events:GameEvent[]) {
  for(const slot of slots(s)){
    const {flag,flagId}=slot;
    if(events.some(e=>e.flagId===flagId && e.type==='scored')) continue;
    if(flag.status==='hidden' && --flag.roundsLeft<=0){
      const first=flagId==='F1';
      const other=first?s.second!.flag:s.flag;
      const occupied=other.status==='announced'?other.nextPosition:other.status==='onGround'?other.position:null;
      const pool=s.map.safeFlagCells!.filter(p=>zone(p,first) &&
        (!slot.lastFlagSpawn || !samePosition(p,slot.lastFlagSpawn)) && (!occupied || !samePosition(p,occupied)));
      if(!pool.length){flag.roundsLeft=1;continue}
      const {value,rngState}=nextRandom(first?s.rngState:s.secondRng!);
      if(first) s.rngState=rngState; else s.secondRng=rngState;
      const position={...pool[pickIndex(value,pool.length)]!};
      const roundsLeft=config.flagAnnounceRounds;
      slot.flag={status:'announced',nextPosition:position,roundsLeft};
      events.push({type:'flagAnnounced',flagId,position,roundsLeft});
    } else if(flag.status==='announced' && --flag.roundsLeft<=0){
      slot.lastFlagSpawn={...flag.nextPosition};
      slot.flag={status:'onGround',position:flag.nextPosition};
      events.push({type:'flagAppeared',flagId,position:flag.nextPosition});
    }
    if(flag.status==='hidden'||flag.status==='announced'||events.some(e=>e.flagId===flagId && e.type==='flagPickedUp')){
      slot.flagIdleRounds=0;
    } else if(++slot.flagIdleRounds>=config.flagRerollRounds && flag.status==='onGround'){
      events.push({type:'flagRerolled',flagId,position:flag.position});
      slot.flag={status:'hidden',roundsLeft:config.flagHiddenRounds};
      slot.flagIdleRounds=0;
    }
  }
}
