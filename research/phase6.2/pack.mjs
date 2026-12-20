// 篩選批次保留逐場計數。逐次微秒陣列只在最終驗證留存。
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { read, groups, quantile } from './summary.mjs';

const batches = {};
for (const batch of process.argv.slice(3)) {
  const rows = read('dist/' + batch + '.gz');
  const timing = {};
  for (const [name, games] of groups(rows)) {
    const us = games.flatMap(x => x.me.decisionUs).sort((a,b) => a-b);
    timing[name] = [0.5, 0.95, 0.99, 1].map(q => quantile(us, q));
  }
  for (const row of rows) for (const s of Object.values(row.stats)) delete s.decisionUs;
  batches[batch] = { timing, rows };
}
writeFileSync(process.argv[2], gzipSync(JSON.stringify(batches), { level: 9 }));
