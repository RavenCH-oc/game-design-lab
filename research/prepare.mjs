import { verifyInputs } from './verify-inputs.mjs';
import { cpSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
verifyInputs(1);
for (const variant of ['B','D']) {
  const target = 'research/dist/' + variant;
  for (const folder of ['core','bots','scripts']) {
    const dest = join(target,folder);
    cpSync(join('games/ctf',folder), dest, {recursive:true});
    for (const file of readdirSync(dest,{recursive:true}).filter(f=>f.endsWith('.ts'))) {
      const path = join(dest,file);
      writeFileSync(path,readFileSync(path,'utf8').replaceAll('\r\n','\n'));
    }
  }
  execFileSync('git',['apply','--ignore-space-change','--directory='+target,'research/'+variant+'.patch'],{stdio:'inherit'});
}
