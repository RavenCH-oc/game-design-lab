import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { play } from './match.mjs';

if (isMainThread) {
  const [out, start, count, threads, ...pairs] = process.argv.slice(2);
  const jobs = [];
  for (const pair of pairs) {
    const [left, right] = pair.split(':');
    for (const a of left.split(',')) for (const b of right.split(',')) {
      for (let i = 0; i < +count; i++) {
        jobs.push([+start + i, a, b]);
        if (a !== b) jobs.push([+start + i, b, a]);
      }
    }
  }
  const t = performance.now();
  const rows = new Array(jobs.length);
  await Promise.all(Array.from({ length: +threads }, (_, thread) => new Promise((resolve, reject) => {
    const batch = jobs.filter((_, i) => i % threads === thread);
    const w = new Worker(new URL(import.meta.url), { workerData: batch });
    let i = thread;
    w.on('message', row => { rows[i] = row; i += +threads; });
    w.on('error', reject);
    w.on('exit', code => code ? reject(Error('exit ' + code)) : resolve());
  })));
  writeFileSync(out, gzipSync(rows.map(r => JSON.stringify(r)).join('\n') + '\n'));
  console.log(rows.length, '場', Math.round((performance.now() - t) / 100) / 10, '秒');
} else {
  for (const [seed, a, b] of workerData) parentPort.postMessage(play(seed, a, b, false, process.env.CTF_SAMPLES === '1'));
}
