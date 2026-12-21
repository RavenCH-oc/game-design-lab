import { readFileSync, writeFileSync } from 'node:fs';

// 將 fit.mjs 選出的最小驗證損失輪次轉成常數；發布時不需要讀檔。
const [output, ...args] = process.argv.slice(2);
const body = args.map(spec => {
  const [name, source] = spec.split('=');
  const { h, d, weights } = JSON.parse(readFileSync(source, 'utf8'));
  const rows = Array.from({ length: h + 1 }, (_, i) =>
    '  ' + weights.slice(i*d, (i+1)*d).join(', ') + ',');
  return 'export const ' + name + ' = { h: ' + h + ', d: ' + d + ', weights: [\n' + rows.join('\n') + '\n] };\n';
});
writeFileSync(output, body.join('\n'));
