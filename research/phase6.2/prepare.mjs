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
