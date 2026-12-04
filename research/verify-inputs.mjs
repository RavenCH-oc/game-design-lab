import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const inputs = JSON.parse(readFileSync(new URL('./baseline-inputs.json', import.meta.url)));
const root = new URL('../', import.meta.url);

// 比對各輪實際使用的凍結輸入；文字統一為 LF，允許不同平台簽出。
export function verifyInputs(phase) {
  for (const [file, expected] of Object.entries(inputs)) {
    if (phase < 3 && (file.startsWith('research/phase3/') || file.startsWith('games/ctf/playtest/'))) continue;
    if (phase < 2 && file.startsWith('research/phase2/')) continue;
    if (phase === 2 && file.startsWith('research/phase2/patches/')) continue;
    const text = readFileSync(new URL(file, root), 'utf8').replaceAll('\r\n', '\n');
    if (createHash('sha256').update(text).digest('hex') !== expected) {
      throw new Error(`歷史研究輸入已改變：${file}`);
    }
  }
}
