import '../phase6.2/prepare.mjs';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const dir = new URL('./dist/', import.meta.url);
mkdirSync(dir, { recursive: true });
const read = path => execFileSync('git', ['show', '651467abdf7509c0195400474837e798549437d6:games/ctf/' + path], {encoding:'utf8'})
  .replaceAll("from '../", "from '../../../games/ctf/");
const save = (file, source) => writeFileSync(new URL(file + '.ts',dir), source);
const master = read('phase62/master.ts').replaceAll("from './", "from '../../../games/ctf/phase62/");
save('master',master);
save('production',read('phase61/production.ts').replace('../../../games/ctf/phase62/master.ts','./master.ts'));
save('zero',master.replace('v += 28','v += 0').replace('v -= 28','v -= 0'));
save('trace', 'export let trace;\n' + master.replace('return { value: v, p, moves',
  'if (!ply) trace = { n, near, moves, replies, base, model, other, immediate, pay, p, expand, stage, otherStage, share };\n      return { value: v, p, moves'));
