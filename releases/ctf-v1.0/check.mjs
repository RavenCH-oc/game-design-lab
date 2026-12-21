import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { reference as old } from './tests/reference.mjs';
import { checkReplays } from './tests/replays.mjs';

// 只照交付清單複製到全新 ESM 專案。正式程式沒有測試、套件安裝或寫檔責任。
const source = new URL('../../games/ctf/official/', import.meta.url);
const files = readFileSync(new URL('./FILES.txt', import.meta.url), 'utf8').trim().split(/\r?\n/);
const all = readdirSync(source, { recursive: true }).map(name => name.replaceAll('\\', '/'));
assert.deepEqual(files, all.filter(name => statSync(new URL(name, source)).isFile()).sort());
const dir = mkdtempSync(join(tmpdir(), 'ctf-v1-'));
try {
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
  let bytes = 0;
  for (const file of files) {
    const original = new URL(file, source);
    const target = join(dir, 'games/ctf/official', file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(original, target);
    bytes += statSync(target).size;
  }
  const gs = await import(pathToFileURL(join(dir, 'games/ctf/official/index.ts')).href);
  assert.deepEqual(gs.getConfig(), old.getConfig());
  assert.deepEqual(gs.difficulties.map(d => [d.id, d.version]), [
    ['easy', 'phase61-1'], ['normal', 'phase63-1'], ['hard', 'phase61-1'], ['master', 'phase63-1'],
  ]);
  assert.equal(gs.gameInfo.defaultBot, 'normal');
  assert.throws(() => gs.createBot('codex', 'B1'));
  assert.throws(() => gs.createBot('runner', 'B1'));
  let games = 0;
  for (const a of gs.difficulties) for (const b of gs.difficulties) {
    let state = gs.createInitialState(42);
    const bots = [gs.createBot(a.id, 'A1'), gs.createBot(b.id, 'B1')];
    while (!gs.getResult(state)) {
      assert(state.round < 250);
      const actions = {};
      for (const [i, c] of state.characters.entries()) {
        if (!c.position) continue;
        const view = gs.getCharacterView(state, c.id);
        const action = bots[i](view);
        assert(gs.isLegalAction(view.state, c.id, action));
        actions[c.id] = action;
      }
      state = gs.resolveRound(state, actions).state;
    }
    assert.deepEqual(gs.getResult(state), state.result);
    games++;
  }
  console.log({ node: process.version, files: files.length, bytes, games, ...checkReplays(gs, old) });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
