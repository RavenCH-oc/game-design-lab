import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {dir} from './game.mjs';
const base='games/ctf/playtest/dist/eight', dest='research/phase3/dist';
for(const [component,file] of [['core','prototype.patch'],['bots','ai.patch']]){
  const p=spawnSync('git',['diff','--no-index','--unified=0','--ignore-space-at-eol',base+'/'+component,dest+'/'+component],{encoding:'utf8'});
  if(p.status!==1)throw Error(p.stderr||'差異未生成');
  writeFileSync(dir+file,p.stdout.replaceAll('a/'+base+'/','a/').replaceAll('b/'+dest+'/','b/').replaceAll('\r\n','\n'));
}
