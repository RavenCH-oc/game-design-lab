import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { match, loadRules, output } from './match.mjs';

const starts = { dev: 71001, validation: 91001 };
const counts = { dev: 16, validation: 128 };
if (isMainThread) {
  const [variant, split, threads = '6'] = process.argv.slice(2);
  assert(['A','B','C','D'].includes(variant) && split in starts);
  const rows = [];
  const jobs = Array.from({length: counts[split]}, (_,i) => starts[split]+i);
  const work = async () => {
    while (jobs.length) {
      const seed = jobs.shift();
      const result = await new Promise((resolve,reject) => {
        const worker = new Worker(new URL(import.meta.url), { workerData: {variant,seed} });
        worker.once('message',resolve);
        worker.once('error',reject);
        worker.once('exit',code => { if (code) reject(new Error('worker exit '+code)); });
      });
      rows.push(...result);
    }
  };
  await Promise.all(Array.from({length:Number(threads)},work));
  rows.sort((a,b) => a.seed-b.seed || a.botA.localeCompare(b.botA) || a.botB.localeCompare(b.botB));
  writeFileSync(output+variant+'-'+split+'.jsonl',rows.map(x=>JSON.stringify(x)).join('\n')+'\n');
  console.log(variant, split, rows.length, 'unique match configurations');
} else {
  const {variant,seed} = workerData;
  const rules = await loadRules(variant);
  const rows = [];
  for (const [a,b] of [['codex','codex'],['codex','attacker'],['attacker','codex'],['attacker','attacker']]) {
    const row = match(rules,variant,seed,a,b);
    if (a === b) {
      assert.deepEqual(match(rules,variant,seed,b,a),row);
      row.swapReplayVerified = true;
    }
    rows.push(row);
  }
  parentPort.postMessage(rows);
}
