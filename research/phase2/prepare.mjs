import { verifyInputs } from '../verify-inputs.mjs';
import { cpSync,mkdirSync,readFileSync,writeFileSync,readdirSync } from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../../',import.meta.url)));
verifyInputs(2);
const root='research/phase2', base='games/ctf';
for(const flavor of ['straight','eight','straightP','eightP','straightFix','eightFix','straightPFix','eightPFix']){
  const target=root+'/dist/'+flavor;
  for(const dir of ['core','bots','scripts']){
    cpSync(base+'/'+dir,target+'/'+dir,{recursive:true});
    for(const f of readdirSync(target+'/'+dir,{recursive:true}).filter(f=>f.endsWith('.ts'))){
      const p=target+'/'+dir+'/'+f;writeFileSync(p,readFileSync(p,'utf8').replaceAll('\r\n','\n'));
    }
  }
  if(flavor.startsWith('eight'))execFileSync('git',['apply','--ignore-space-change','--directory='+target,'research/B.patch']);
  const edit=(file,a,b)=>{
    const p=target+'/'+file, text=readFileSync(p,'utf8');
    if(text.split(a).length!==2)throw Error('版本不符 '+p);
    writeFileSync(p,text.replace(a,b));
  };
  if(flavor.includes('P')){
    edit('core/types.ts','  walls: Position[];','  walls: Position[];\n  safeFlagCells?: Position[];');
    edit('core/state.ts',"import { startFlagCycle }","import { survey } from '../../../routes.ts';\nimport { startFlagCycle }");
    edit('core/state.ts','  const characters: Character[]',`  map.safeFlagCells = survey(map).filter(c => c.allowed).map(({x,y}) => ({x,y}));
  if (map.safeFlagCells.length < 2) throw Error('P 不適用');
  const characters: Character[]`);
    edit('core/flag.ts',`  const x = midlineX(map);
  const cells: Position[] = [];
  for (let y = 0; y < map.height; y++) {
    const cell = { x, y };
    if (!isWall(cell, map)) cells.push(cell);
  }
  return cells;`,`  if (!map.safeFlagCells) throw Error('缺少已驗證的 P 候選清單');
  return map.safeFlagCells;`);
    edit('bots/codex/index.ts','  CTF_CONFIG,','  flagCandidateCells, CTF_CONFIG,');
    edit('bots/codex/index.ts',`const candidates = geo.cells.filter(p => p.x === Math.floor(state.map.width / 2) &&
      !state.map.walls.some(w => samePosition(p, w)) && (!state.lastFlagSpawn || !samePosition(p, state.lastFlagSpawn)));`,`const candidates = flagCandidateCells(state.map).filter(p => !state.lastFlagSpawn || !samePosition(p, state.lastFlagSpawn));`);
  }
  if(flavor.endsWith('Fix'))edit('bots/codex/index.ts','if (geo.shotsFor(shootRangeOf(defender, config))','if (defender.overheated || geo.shotsFor(shootRangeOf(defender, config))');
  if(['straightP','straightFix'].includes(flavor)){
    let patch='';
    for(const dir of ['core','bots']){
      const result=spawnSync('git',['diff','--no-index','--ignore-space-at-eol',base+'/'+dir,target+'/'+dir],{encoding:'utf8'});
      if(result.status>1)throw Error(result.stderr);
      patch+=result.stdout.replaceAll('a/'+base+'/','a/').replaceAll('b/'+target+'/','b/');
    }
    mkdirSync(root+'/patches',{recursive:true});
    writeFileSync(root+'/patches/'+flavor+'.patch',patch.replaceAll('\r\n','\n'));
  }
}
