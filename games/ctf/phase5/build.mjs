// 沿用 4.1 的同步移動、射擊與重生。只替換涉及旗幟的步驟，來源漂移時停止建置。
import '../phase41/build.mjs';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
const path = name=>new URL(name,import.meta.url);
let source=readFileSync(path('../phase41/dist/core/resolve.ts'),'utf8').replaceAll('\r\n','\n');
function edit(from,to){
  const next=source.replace(from,to);
  if(next===source || (typeof from==='string' && source.split(from).length!==2 && !['    next.flag = { status:', "type: 'flagDropped',"].includes(from))) throw Error('雙旗來源不符 '+from);
  source=next;
}
edit(/from '\.\//g,"from '../../phase41/dist/core/");
edit(/import \{ advanceFlagStage.*;/,`import { holding, ground, slots, tick } from '../flags.ts';
import type { GameState, GameEvent } from '../../playtest/rules.ts';`);
edit('  GameEvent,','');
edit('  GameState,','');
edit('  ResolveOutput,','');
edit('): ResolveOutput {',') {');
edit(/  const carrierIdAtStart = .*;/,"  if (!next.second || next.flagId !== 'F1') throw Error('缺少雙旗狀態');");
edit('actions[character.id], carrierIdAtStart','actions[character.id], holding(next,character.id) ? character.id : null');
edit('    next.flag = { status:', '    const slot = holding(next,character.id)!;\n    slot.flag = { status:');
edit("type: 'flagDropped',","type: 'flagDropped', flagId: slot.flagId,");
edit(/  let pickerId:[\s\S]*?(?=  \/\/ ── 步驟 5)/,`  const pickers = new Set<string>();
  for (const slot of slots(next)) {
    const flag = slot.flag;
    if (flag.status !== 'onGround') continue;
    const picker = next.characters.find(c => movedIds.has(c.id) && c.position &&
      samePosition(c.position,flag.position) && !holding(next,c.id));
    if (!picker) continue;
    pickers.add(picker.id);
    slot.flag = {status:'carried',carrierId:picker.id};
    events.push({type:'flagPickedUp',flagId:slot.flagId,characterId:picker.id,position:flag.position});
  }
  const scores = slots(next).flatMap(slot=>{
    const flag = slot.flag;
    if(flag.status!=='carried') return [];
    const c = next.characters.find(c=>c.id===flag.carrierId)!;
    return c.position && isScoringCell(c.position,c.team,next.map,config) ? [{slot,c}] : [];
  });
  for(const {c} of scores) next.scores[c.team]++;
  for(const {slot,c} of scores){
    slot.flag={status:'hidden',roundsLeft:config.flagHiddenRounds};
    slot.flagIdleRounds=0;
    events.push({type:'scored',flagId:slot.flagId,characterId:c.id,team:c.team,scores:{...next.scores}});
  }
  const scoredThisRound = scores.length>0;
  const scoringTeam = scores.length===1 ? scores[0]!.c.team : null;

`);
edit('movedIds, pickerId,','movedIds, pickers,');
edit('pickerId: string | undefined','pickers: Set<string>');
edit('pickerId === shooter.id','pickers.has(shooter.id)');
edit(/const isCarrier = next.flag.*;/,'const isCarrier = holding(next,targetId);');
edit(/next.flag = \{ status:/g,'isCarrier.flag = { status:');
edit(/type: 'flagDropped', characterId/g,"type: 'flagDropped', flagId:isCarrier.flagId, characterId");
edit('  const flag = next.flag;', '  const flag = first && ground(next,first.to);');
edit(/flag.status === 'onGround' && samePosition\(flag.position, (first.to|position)\)/g,'!!flag');
edit("=== 'groundFlag' && atFlag","=== 'groundFlag' && atFlag && plans.every(p=>!holding(next,p.character.id))");
edit('atFlag: !!flag','...(flag ? {flagId:flag.flagId} : {}), atFlag: !!flag');
edit(/function updateFlagIdle[\s\S]*?(?=function resolveCountdowns)/,'');
edit(/  if \(!scoredThisRound\) \{\n    advanceFlagStage.*\n  }/,'');
edit('updateFlagIdle(next','tick(next');
edit('scoringTeam, knockdownTeams, config','scoringTeam, scores.length === 2 ? new Set<Team>() : knockdownTeams, config');
edit('if (scoringTeam && state.scores[scoringTeam]', 'const leader = state.scores.A > state.scores.B ? "A" : "B";\n    if (state.scores.A !== state.scores.B && state.scores[leader]');
edit("winner: scoringTeam, reason: 'reachedWinningScore'","winner: leader, reason: 'reachedWinningScore'");
mkdirSync(path('dist/'),{recursive:true});
writeFileSync(path('dist/resolve.ts'),source);
