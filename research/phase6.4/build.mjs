// 僅供舊研究腳本建置相容模組，不作平台交付。
import {build} from 'esbuild';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {scenarioOpening} from '../../server/scenarios.ts';
import {STEAL_SCENARIOS} from '../../games/ctf/playtest/scenarioList.ts';
const dir='dist/ctf-v1.0/';
mkdirSync(dir,{recursive:true});
const fixtures=Object.fromEntries(Object.keys(STEAL_SCENARIOS).map(id=>[id,scenarioOpening(id)]));
await build({entryPoints:['research/phase6.4/entry.mjs'],bundle:true,platform:'node',
  format:'esm',target:'node22',outfile:dir+'index.mjs',define:{__GS_SCENARIOS__:JSON.stringify(fixtures)}});
const core='games/ctf/phase4/dist/core/';
const read=file=>readFileSync(file,'utf8').replaceAll('\r\n','\n');
writeFileSync(dir+'index.d.mts',read(core+'types.ts').replace("type: 'move'; direction: Direction","type: 'move'; direction: CardinalDirection")
  +'\n'+read(core+'config.ts').split('export const CTF_CONFIG')[0]+'\n'+read('research/phase6.4/api.d.mts'));
