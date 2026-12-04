import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const output = fileURLToPath(new URL('./results/', import.meta.url));
mkdirSync(output, { recursive: true });

export async function loadRules(variant) {
  const dir = ['B','D'].includes(variant) ? './dist/' + variant + '/' : '../games/ctf/';
  const mod = path => import(new URL(dir + path, import.meta.url));
  const [core, runner, geometry] = await Promise.all([
    mod('core/index.ts'), mod('scripts/matchRunner.ts'), mod('bots/codex/geometry.ts')
  ]);
  const config = { ...core.CTF_CONFIG, shootRange: variant === 'C' ? 2 : 3 };
  return { core, runner, geometry, config };
}

function streak() { return { now: 0, max: 0, end: 0, episodes: 0 }; }
function update(st, condition, round, threshold) {
  st.now = condition ? st.now + 1 : 0;
  if (st.now === threshold) st.episodes++;
  if (st.now > st.max) { st.max = st.now; st.end = round; }
}

export function match(rules, variant, seed, botA, botB, trace = false) {
  const { core, runner, geometry, config } = rules;
  const bots = runner.createMatchBots(botA, botB, seed, config);
  let s = core.createInitialState(config, seed);
  const geo = geometry.createGeometry(s.map, config.shootRange);
  const homes = Object.fromEntries(['A','B'].map(team => {
    const goals = core.scoringCells(team, s.map, config);
    return [team, geo.cells.map(p => Math.min(...goals.map(g => geo.distance(p, g, team))))];
  }));
  const history = new Set();
  const digest = createHash('sha256');
  const log = trace ? [{ map: s.map, variant, seed, botA, botB }] : null;
  const m = { variant, seed, botA, botB, shots: 0, hits: 0, damage: 0, diagonal: 0, diagHit: 0,
    diagonalMoves: 0, repeatedFire: 0, invalid: 0, terrainBlocked: 0, actions: 0,
    pickups: 0, lostToHit: 0, carry: 0, noAdvance: 0, exposed: 0, narrow: 0, repeats: 0,
    noScore: streak(), noKO: streak(), quiet: streak(), stuck: streak() };
  let prevCarrier = null;
  while (!s.result) {
    const actions = {};
    for (const c of s.characters) if (c.position) {
      actions[c.id] = bots[c.id](core.getCharacterView(s, c.id));
      m.actions++;
    }
    const { state: n, events } = core.resolveRound(s, actions, config);
    digest.update(JSON.stringify([actions, events, n]));
    const has = type => events.some(e => e.type === type);
    update(m.noScore, !has('scored'), n.round, 30);
    update(m.noKO, !has('knockedDown'), n.round, 30);
    update(m.quiet, !has('scored') && !has('knockedDown'), n.round, 30);
    for (const e of events) {
      if (e.type === 'shot') {
        m.shots++; if (e.hitId) m.hits++;
        const shooter = s.characters.find(c => c.id === e.shooterId);
        if (shooter.stationaryShots > 0) m.repeatedFire++;
        if (!core.DIRECTIONS.includes(e.direction)) { m.diagonal++; if (e.hitId) m.diagHit++; }
      }
      if (e.type === 'moved' && e.from.x !== e.to.x && e.from.y !== e.to.y) m.diagonalMoves++;
      if (e.type === 'damaged') m.damage++;
      if (e.type === 'flagPickedUp') m.pickups++;
      if (e.type === 'flagDropped' && e.reason !== 'dropped') m.lostToHit++;
      if (e.type === 'invalidAction') m.invalid++;
      if (e.type === 'moveBlocked' && ['wall','outOfBounds','enemySpawn'].includes(e.reason)) m.terrainBlocked++;
    }
    const carrier = s.flag.status === 'carried' && s.characters.find(c => c.id === s.flag.carrierId);
    let context = null;
    if (carrier) {
      const enemy = s.characters.find(c => c.team !== carrier.team);
      const dist = homes[carrier.team];
      const from = geo.key(carrier.position);
      const options = geo.next[from].filter((to,d) => to >= 0 && geo.canMove(carrier.position,d,carrier.team) && dist[to] < dist[from]);
      const canShoot = enemy.position && !enemy.overheated && !carrier.invulnerableRoundsLeft;
      const covered = to => canShoot && dist[to] !== 0 &&
        geo.shotsFor(core.shootRangeOf(enemy, config))[geo.key(enemy.position)][to] >= 0;
      const exposed = options.length > 0 && options.every(covered);
      const moved = events.find(e => e.type === 'moved' && e.characterId === carrier.id);
      const after = moved ? dist[geo.key(moved.to)] : dist[from];
      const stalled = after >= dist[from];
      m.carry++; if (stalled) m.noAdvance++; if (exposed) m.exposed++; if (options.length === 1) m.narrow++;
      if (prevCarrier !== carrier.id) m.stuck.now = 0;
      update(m.stuck, stalled, n.round, 5);
      context = { id: carrier.id, from: dist[from], after, options: options.length, exposed };
    } else { m.stuck.now = 0; }
    prevCarrier = n.flag.status === 'carried' && n.flag.carrierId === carrier?.id ? carrier.id : null;
    const signature = JSON.stringify([n.phase,n.characters,n.flag,n.lastFlagSpawn,n.scores,n.knockdowns]);
    if (history.has(signature)) m.repeats++;
    history.add(signature);
    if (log) log.push({ r: n.round, actions, events, characters: n.characters, flag: n.flag, score: n.scores, ko: n.knockdowns, context });
    s = n;
  }
  if (log) writeFileSync(output + 'trace-' + [variant,seed,botA,botB].join('-') + '.jsonl', log.map(x=>JSON.stringify(x)).join('\n')+'\n');
  return { ...m, rounds:s.round, scores:s.scores, kos:s.knockdowns, ...s.result, hash:digest.digest('hex') };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [variant, seed, a, b] = process.argv.slice(2);
  console.log(JSON.stringify(match(await loadRules(variant), variant, Number(seed), a, b, true)));
}
