import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { gzipSync } from 'node:zlib';
import { play, setup } from './game.mjs';
import design from './design.json' with { type: 'json' };

const [split = 'explore', requested = String(Math.min(6, availableParallelism()))] = process.argv.slice(2);
const matchups = [['codex', 'codex'], ['codex', 'attacker'], ['attacker', 'codex'], ['attacker', 'attacker']];
const controls = ['codex', 'attacker'].flatMap(bot => [[bot, bot + '-control'], [bot + '-control', bot],
  [bot + '-control', bot + '-control']]);
const output = new URL('./raw/', import.meta.url);
const hash = path => createHash('sha256').update(readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n')).digest('hex');
if (isMainThread) {
  assert(['explore', 'formal', 'control'].includes(split));
  const { first, count, mixedAndAttacker } = design[split === 'control' ? 'explore' : split];
  const variants = split === 'control' ? ['M'] : design.variants;
  const pairs = split === 'control' ? controls : matchups;
  const seeds = Array.from({ length: count }, (_, index) => first + index);
  const queued = [];
  const failures = [];
  const sources = ['./design.json', './batch.mjs', './game.mjs', '../../games/ctf/phase4/bots.ts',
    '../../games/ctf/phase4/prepare.mjs', '../../games/ctf/phase4/pillars.ts', '../../games/ctf/phase4/engine.ts'];
  const version = Object.fromEntries(sources.map(path => [path, hash(path)]));
  const firstFlags = [];
  for (const [i, seed] of seeds.entries()) {
    const boards = {};
    for (const v of variants) {
      try { boards[v] = setup(v, seed); }
      catch (error) {
        if (!/P 不適用|柱子地圖種子/.test(error.message)) throw error;
        failures.push({ v, seed, message: error.message });
      }
    }
    const compare = (a, b) => {
      if (!boards[a] || !boards[b]) return;
      const { breakable: _a, ...left } = boards[a].state.map;
      const { breakable: _b, ...right } = boards[b].state.map;
      assert.deepEqual(left, right);
    };
    compare('EP', 'W'); compare('EP', 'M'); compare('G', 'GM');
    firstFlags.push({ seed, variants: Object.fromEntries(Object.entries(boards).map(([v, x]) => [v, x.state.map.safeFlagCells])) });
    for (const [a, b] of i < mixedAndAttacker ? pairs : pairs.slice(0, 1)) {
      for (const v of variants) if (boards[v]) queued.push({ v, seed, a, b, trace: i === 0 && split !== 'control' });
    }
  }
  const workers = Number(requested);
  assert(Number.isInteger(workers) && workers > 0);
  mkdirSync(output, { recursive: true });
  mkdirSync(new URL('./replays/', import.meta.url), { recursive: true });
  const manifest = { split, seeds, failures, firstFlags, games: queued.length, workers, node: process.version, version };
  writeFileSync(new URL(split + '-manifest.json', output), JSON.stringify(manifest, null, 2) + '\n');
  const partitions = Array.from({ length: workers }, () => []);
  queued.forEach((job, i) => partitions[i % workers].push(job));
  const groups = await Promise.all(partitions.map((data, i) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: data });
    worker.on('message', result => {
      if (typeof result === 'number') console.log(split, 'worker', i + 1, result, '/', data.length);
      else resolve(result);
    });
    worker.once('error', reject);
    worker.once('exit', code => { if (code) reject(new Error('worker ' + code)); });
  })));
  const rows = groups.flat().sort((a, b) => a.seed - b.seed || a.v.localeCompare(b.v) || a.a.localeCompare(b.a) || a.b.localeCompare(b.b));
  assert.equal(rows.length, queued.length);
  for (const [path, digest] of Object.entries(version)) assert.equal(hash(path), digest, path);
  writeFileSync(new URL(split + '.jsonl.gz', output), gzipSync(rows.map(row => JSON.stringify(row)).join('\n') + '\n'));
  console.log(split, rows.length, '場完成', failures.length, '地圖不適用');
} else {
  const rows = [];
  for (const job of workerData) {
    const { row, records } = play(job.v, job.seed, job.a, job.b, job.trace);
    rows.push(row);
    if (records) {
      const name = [job.v, job.seed, job.a, job.b].join('-') + '.jsonl.gz';
      writeFileSync(new URL('./replays/' + name, import.meta.url), gzipSync(records.map(r => JSON.stringify(r)).join('\n') + '\n'));
    }
    if (rows.length % 25 === 0) parentPort.postMessage(rows.length);
  }
  parentPort.postMessage(rows);
}
