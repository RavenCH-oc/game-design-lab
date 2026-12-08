import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { compound, move, shoot, stay, tactics } from '../../games/ctf/phase4/tactics.ts';
import { phase4Config, resolveRound } from '../../games/ctf/phase4/engine.ts';
import { legalActions } from '../../games/ctf/phase4/bots.ts';
import { createGeometry } from '../../games/ctf/playtest/dist/eight/bots/codex/geometry.ts';

const cases = tactics().map(entry => {
  const { state, variant, id, a, b } = entry;
  const config = phase4Config(variant);
  const geo = createGeometry(state.map, config.shootRange);
  const legal = state.characters.map(c => legalActions(state, c, config, geo));
  const resolve = (A1, B1, before = state) => resolveRound(before, { A1, B1 }, config);
  const example = resolve(a, b);
  const matrix = legal[0].map(A1 => legal[1].map(B1 => resolve(A1, B1)));
  const followups = id === '06-cooldown' || id === '14-apparent-dominance' ? [
    { after: a, A1: stay, B1: shoot('left'), result: resolve(stay, shoot('left'), example.state) },
    { after: move('right'), A1: shoot('right'), B1: shoot('left'),
      result: resolve(shoot('right'), shoot('left'), resolve(move('right'), b).state) },
    { after: compound('right', 'right'), A1: move('up'), B1: shoot('left'),
      result: resolve(move('up'), shoot('left'), resolve(compound('right', 'right'), b).state) },
  ] : [];
  if (id === '11-status') {
    const hot = structuredClone(state);
    hot.characters[0].overheated = true;
    hot.characters[0].stationaryShots = 3;
    const denied = resolve(a, b, hot);
    followups.push({ scenario: 'overheated', result: denied });
    const shielded = structuredClone(denied.state);
    shielded.characters[1].invulnerableRoundsLeft = 1;
    const blocked = resolve(a, b, shielded);
    followups.push({ scenario: 'invulnerable-target', result: blocked });
    const vulnerable = structuredClone(blocked.state);
    vulnerable.characters[0].hp = 1;
    let node = resolve(stay, shoot('left'), vulnerable);
    followups.push({ scenario: 'knocked-down', result: node });
    for (let i = 0; i < config.knockedDownRounds; i++) {
      node = resolve(stay, stay, node.state);
      followups.push({ scenario: 'countdown', result: node });
    }
  }
  return { ...entry, legal, example, matrix, followups };
});
mkdirSync(new URL('./raw/', import.meta.url), { recursive: true });
writeFileSync(new URL('./raw/tactics.json.gz', import.meta.url), gzipSync(JSON.stringify(cases) + '\n'));
console.log(cases.length, '固定局面，', cases.reduce((sum, c) => sum + c.legal[0].length * c.legal[1].length, 0), '種成對動作');
