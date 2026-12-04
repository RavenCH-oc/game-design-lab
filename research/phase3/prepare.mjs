import { verifyInputs } from '../verify-inputs.mjs';
import {cpSync, readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {applyAi} from './prepare-ai.mjs';

process.chdir(fileURLToPath(new URL('../../', import.meta.url)));
verifyInputs(3);
execFileSync(process.execPath,['games/ctf/playtest/prepare.mjs']);
const dir='research/phase3/dist';
mkdirSync(dir,{recursive:true});
for(const part of ['bots','core']) cpSync('games/ctf/playtest/dist/eight/'+part,dir+'/'+part,{recursive:true});
const edit=(file,old,next)=>{
  const path=dir+'/'+file;
  const data=readFileSync(path,'utf8');
  if(data.split(old).length!==2) throw Error(file+' '+old);
  writeFileSync(path,data.replace(old,next));
};

edit('core/state.ts','../../../../../../research/phase2/routes.ts','../../../phase2/routes.ts');
edit('core/config.ts','export interface CtfConfig {','export interface CtfConfig {\n  throwFlag?: boolean;');
edit('core/types.ts',"  | { type: 'dropFlag' }","  | { type: 'dropFlag' }\n  | { type: 'throwFlag'; direction: Direction }");
edit('core/types.ts','  walls: Position[];','  walls: Position[];\n  breakable?: Position[];');
edit('core/types.ts','      hitId: string | null;','      hitId: string | null;\n      wallHit?: Position;');
edit('core/types.ts',"  | { type: 'shotBlockedByInvulnerable'","  | { type: 'flagThrown'; characterId: string; from: Position; position: Position; direction: Direction }\n  | { type: 'wallDestroyed'; position: Position; shooterIds: string[] }\n  | { type: 'shotBlockedByInvulnerable'");
edit('core/resolve.ts',"import { advanceFlagStage","import { throwLanding, key } from '../../mechanics.ts';\nimport { advanceFlagStage");
edit('core/resolve.ts','carrierIdAtStart, events);','carrierIdAtStart, next, config, events);');
edit('core/resolve.ts','  carrierIdAtStart: string | null,','  carrierIdAtStart: string | null,\n  state: GameState,\n  config: CtfConfig,');
edit('core/resolve.ts',"    case 'dropFlag':",`    case 'throwFlag':
      if (!config.throwFlag || !isCarrier || !isDirection(action.direction) ||
        !throwLanding(state, character.position!, action.direction)) return reject('此方向無法投擲');
      return { type: 'throwFlag', direction: action.direction };
    case 'dropFlag':`);
edit('core/resolve.ts',"    if (chosenActions.get(character.id)?.type !== 'dropFlag') continue;",`    const action = chosenActions.get(character.id);
    if (action?.type === 'throwFlag') {
      const position = throwLanding(next, character.position, action.direction)!;
      next.flag = { status: 'onGround', position };
      events.push({ type: 'flagThrown', characterId: character.id, from: character.position, position, direction: action.direction });
      continue;
    }
    if (action?.type !== 'dropFlag') continue;`);
edit('core/resolve.ts','  const hits = new Map<string, string[]>();','  const hits = new Map<string, string[]>();\n  const broken = new Map<string, { position: Position; shooterIds: string[] }>();');
edit('core/resolve.ts','const { character: target, endPosition }','const { character: target, endPosition, wallHit }');
edit('core/resolve.ts','      hitId: target?.id ?? null,','      hitId: target?.id ?? null,\n      ...(wallHit ? { wallHit } : {}),');
edit('core/resolve.ts','    if (!target) continue;',`    if (wallHit) {
      const hit = broken.get(key(wallHit)) ?? { position: wallHit, shooterIds: [] };
      hit.shooterIds.push(shooter.id);
      broken.set(key(wallHit), hit);
    }
    if (!target) continue;`);
edit('core/resolve.ts','  return { knockedDownIds, knockdownTeams };',`  if (broken.size) {
    next.map.walls = next.map.walls.filter(p => !broken.has(key(p)));
    next.map.breakable = next.map.breakable!.filter(p => !broken.has(key(p)));
    for (const hit of broken.values()) events.push({ type: 'wallDestroyed', ...hit });
  }
  return { knockedDownIds, knockdownTeams };`);
edit('core/resolve.ts','endPosition: Position } {','endPosition: Position; wallHit?: Position } {');
edit('core/resolve.ts','    if (!isInsideBoard(nextCell, state.map) || isWall(nextCell, state.map)) break;',`    if (!isInsideBoard(nextCell, state.map)) break;
    if (isWall(nextCell, state.map)) {
      if (state.map.breakable?.some(p => samePosition(p, nextCell))) {
        return { character: null, endPosition: nextCell, wallHit: nextCell };
      }
      break;
    }`);
applyAi(edit);
