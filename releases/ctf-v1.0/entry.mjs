import { isDifficulty, productionBot } from '../../games/ctf/phase61/production.ts';
import { isDeepStrictEqual as equal } from 'node:util';
import { variant, policy } from '../../games/ctf/phase51/variants.ts';
import { phase4Config, shootRangeOf } from '../../games/ctf/phase4/engine.ts';
import { legalActions as enumerate } from '../../games/ctf/phase4/bots.ts';
import { createGeometry } from '../../games/ctf/playtest/dist/eight/bots/codex/geometry.ts';
import { summarize } from '../../server/replay.ts';
export { toPublicState, getCharacterView } from '../../games/ctf/phase5/flags.ts';
import { toPublicState } from '../../games/ctf/phase5/flags.ts';

const gs = variant('GS');
const config = phase4Config('GM');
export const getConfig = () => structuredClone(config);
export const createInitialState = seed => gs.createInitialState(config,seed);
export const resolveRound = (state,actions) => gs.resolveRound(state,actions,config);
export const shootRange = character => shootRangeOf(character,config);
export function legalActions(state,id) {
  const c = state.characters.find(p=>p.id===id);
  if(!c || !c.position || state.result) return [];
  return enumerate(state,c,config,createGeometry(state.map,config.shootRange));
}
export function createBot(kind,id,strategySeed=0) {
  if (isDifficulty(kind)) return productionBot(kind,id,config,strategySeed);
  if(!['codex','attacker','runner','random'].includes(kind)) throw Error('未知 GS AI');
  return policy(kind,id,config);
}
export function verifyReplay(r) {
  const check=(ok,key)=>{if(!ok)throw Error('GS 回放不符 '+key)};
  check(r.rules==='GS' && r.version==='ctf-v0.8-playtest-6' && equal(r.config,config),'版本或設定');
  const scenarios=__GS_SCENARIOS__;
  let state=createInitialState(r.seed);
  if(r.scenario!==undefined){
    check(Object.hasOwn(scenarios,r.scenario) && scenarios[r.scenario].seed===r.seed,'局面');
    state=scenarios[r.scenario];
  }
  check(equal(r.map,state.map)&&equal(r.initial,toPublicState(state)),'開局');
  for(const f of r.rounds){
    check(!state.result && f.round===state.round+1 && f.actions && typeof f.actions==='object','回合 '+f.round);
    const out=resolveRound(state,f.actions);
    state=out.state;
    check(equal(out.events,f.events)&&equal(toPublicState(state),f.state),'事件或狀態 '+f.round);
  }
  if(r.summary)check(equal(summarize(r),r.summary),'摘要');
  check(r.roundCount===state.round && equal(state.scores,r.scores)&&equal(state.knockdowns,r.knockdowns),'結算');
  const left=r.result?.reason==='opponentLeft';
  check(['playing','abandoned','finished'].includes(r.status) && (r.status==='finished')===Boolean(r.result)
    && (left? !state.result && ['A','B'].includes(r.result.winner):equal(r.result,state.result)),'勝負');
  return toPublicState(state);
}
