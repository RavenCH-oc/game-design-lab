import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

// 從研究檢查點固定舊候選，避免直接改到對手。只有重跑研究聯賽需要 Git 歷史。
const checkpoint = '824aec86b5b8c5336b0ff2da232748b422de2d09';
const dir = new URL('./dist/', import.meta.url);
mkdirSync(dir, { recursive: true });
for (const file of ['arena','features','position','route','tactics','master','search','weights','advanced']) {
  const source = execFileSync('git', ['show', checkpoint + ':games/ctf/phase62/' + file + '.ts'], { encoding: 'utf8' });
  writeFileSync(new URL(file + '.ts', dir), source.replaceAll("from '../", "from '../../../games/ctf/"));
}
// 第二次篩選使用 D1 權重。把它和新的研究模型都放在忽略的目錄，避免發布時帶入舊權重。
const later = 'a8b063ba02d526d365c88d4e647b6aed4f97c2c6';
for (const file of ['trials','expert','original']) {
  const path = file === 'original' ? 'games/ctf/phase62/weights.ts' : 'research/phase6.2/'+file+'.ts';
  const source = execFileSync('git', ['show', later + ':' + path], {encoding:'utf8'});
  writeFileSync(new URL(file + '.ts', dir), source
    .replace("from '../../games/ctf/phase62/weights.ts'", "from './original.ts'")
    .replaceAll("from '../../games/ctf/", "from '../../../games/ctf/"));
}
const corner = execFileSync('git', ['show', 'ac733aa9352b5c442a28de438e681b4932033f16:games/ctf/phase62/master.ts'], {encoding:'utf8'});
writeFileSync(new URL('corner.ts', dir), corner.replaceAll("from '../", "from '../../../games/ctf/")
  .replaceAll("from './", "from '../../../games/ctf/phase62/"));
