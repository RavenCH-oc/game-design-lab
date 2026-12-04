import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../../../', import.meta.url)));
const source = 'games/ctf';
const phase2 = 'research/phase2';
for (const name of ['straight', 'eight']) {
  const target = `${source}/playtest/dist/${name}`;
  for (const folder of ['core', 'bots']) {
    const destination = `${target}/${folder}`;
    cpSync(`${source}/${folder}`, destination, { recursive: true });
    for (const file of readdirSync(destination, { recursive: true })) {
      if (!file.endsWith('.ts')) continue;
      const path = `${destination}/${file}`;
      writeFileSync(path, readFileSync(path, 'utf8').replaceAll('\r\n', '\n'));
    }
  }
  const apply = (patch, ...options) => execFileSync('git', [
    'apply', '--ignore-space-change', `--directory=${target}`, ...options, patch,
  ]);
  if (name === 'eight') apply('research/B.patch');
  apply(`${phase2}/patches/straightP.patch`, ...(name === 'eight' ? [`--exclude=${target}/bots/codex/index.ts`] : []));
  apply(`${phase2}/patches/straightFix.patch`);
  const adjust = (file, from, to) => {
    const path = `${target}/${file}`;
    const content = readFileSync(path, 'utf8');
    if (!content.includes(from)) throw new Error(`研究補丁與來源不符 (${file})`);
    writeFileSync(path, content.replace(from, to));
  };
  adjust('core/state.ts', '../../../routes.ts', '../../../../../../research/phase2/routes.ts');
  // P 地圖無法使用時，伺服器可回報開房錯誤。
  adjust('core/state.ts', "throw Error('P 不適用')", "throw new RangeError('P 不適用')");
  if (name === 'eight') {
    adjust('bots/codex/index.ts', '  CTF_CONFIG,', '  flagCandidateCells, CTF_CONFIG,');
    adjust('bots/codex/index.ts', `geo.cells.filter(p => p.x === Math.floor(state.map.width / 2) &&
      !state.map.walls.some(w => samePosition(p, w)) && (!state.lastFlagSpawn || !samePosition(p, state.lastFlagSpawn)))`,
    'flagCandidateCells(state.map).filter(p => !state.lastFlagSpawn || !samePosition(p, state.lastFlagSpawn))');
  }
}

// 使用第三輪保存的差異與研究模組，讓對戰和研究共享同一份規則及 AI。
const phase3 = 'research/phase3/dist';
for (const folder of ['core', 'bots']) {
  cpSync(`${source}/playtest/dist/eight/${folder}`, `${phase3}/${folder}`, { recursive: true });
}
for (const name of ['prototype', 'ai']) {
  execFileSync('git', ['apply', '--unidiff-zero', `--directory=${phase3}`, `research/phase3/${name}.patch`]);
}
