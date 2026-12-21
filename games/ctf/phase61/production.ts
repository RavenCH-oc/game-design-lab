import { createGeometry, type Geometry } from '../playtest/dist/eight/bots/codex/geometry.ts';
import { legalActions, prune, safeEscape } from '../phase4/bots.ts';
import { canShoot, fnv1a, samePosition, scoringCells, shootRangeOf, SHOT_DIRECTIONS, step,
  type Action, type Character, type Position } from '../phase4/engine.ts';
import { policy, variant } from '../phase51/variants.ts';
import { intercept } from './intercept.ts';
import { arena, actionOf, type Arena } from '../phase62/arena.ts';
import { plans } from '../phase62/tactics.ts';
import { finish } from '../phase62/route.ts';
import { masterBot } from '../phase62/master.ts';
import type { Bot, CtfConfig } from '../playtest/rules.ts';

export const difficulties = [
  { id: 'easy', name: '簡單' },
  { id: 'normal', name: '普通' },
  { id: 'hard', name: '困難' },
  { id: 'master', name: '大師' },
] as const;
type Difficulty = typeof difficulties[number]['id'];
export const isDifficulty = (kind: string): kind is Difficulty => difficulties.some(d => d.id === kind);
const gs = variant('GS');

function landing(action: Action, origin: Position) {
  if (action.type === 'move') return step(origin, action.direction);
  if (action.type === 'moveShoot') return step(origin, action.moveDirection);
  return origin;
}

export function productionBot(level: Difficulty, id: string, config: CtfConfig, strategySeed = 0): Bot {
  if (level === 'master') return masterBot(id, config, strategySeed);
  const base = policy(level === 'easy' ? 'runner' : 'codex', id, config);
  let geo: Geometry;
  let board: Arena, routes: ReturnType<typeof plans>;
  const visits = new Map<number, number>();
  let lastShot = -1;
  let previous = '';
  let repeats = 0;
  return view => {
    const s = view.state;
    const me = s.characters.find(c => c.id === id)!;
    const foe = s.characters.find(c => c.id !== id)!;
    if (!me.position || s.result) return { type: 'stay' };
    const fallback = base(view);
    const from = me.position;
    const enemy = foe.position;
    if (!enemy) return fallback;
    geo ??= createGeometry(s.map, config.shootRange);
    const flag = s.flag;
    const mine = flag.status === 'carried' && flag.carrierId === id;
    const theirs = flag.status === 'carried' && !mine;
    const distance = (p: Position, q: Position) => geo.distance(p, q, me.team);
    const pair = JSON.stringify([from, enemy, flag]);
    repeats = pair === previous ? repeats + 1 : 0;
    previous = pair;
    const tie = fnv1a(JSON.stringify([id, s.round, from, enemy])) / 2 ** 32;
    const shotAt = (target: Position): Action | undefined => {
      if (!canShoot(s, me) || foe.invulnerableRoundsLeft) return;
      const ray = geo.shotsFor(shootRangeOf(me, config))[geo.key(from)]![geo.key(target)]!;
      const direction = SHOT_DIRECTIONS[ray];
      if (direction) return { type: 'shoot', direction };
    };
    const contest = flag.status === 'onGround' && distance(from, flag.position) === 1 &&
      geo.distance(enemy, flag.position, foe.team) === 1;
    if (level === 'easy') {
      // 以眼前目標為主，卡住後才嘗試守旗格。
      if (contest && repeats && tie < 0.65) return shotAt(flag.position) ?? fallback;
      const direct = from.x === enemy.x || from.y === enemy.y ? shotAt(enemy) : undefined;
      if (direct && (theirs || repeats || foe.hp === 1)) return direct;
      if (!theirs) return fallback;
      const moves = legalActions(s, me, config, geo).filter(a => a.type === 'move');
      const chase = moves.filter(a => !samePosition(landing(a, from), enemy));
      return chase.sort((a, b) => distance(landing(a, from), enemy) - distance(landing(b, from), enemy))[0] ?? fallback;
    }

    const urgent = s.phase === 'overtime' || s.scores[foe.team] >= config.winningScore - 1 ||
      (s.round >= config.regularMaxRounds - 12 && s.scores[me.team] <= s.scores[foe.team]);
    if (level === 'normal') {
      // 對手無法還火時把握空檔。仍可能因同格碰撞而失敗。
      if (contest && (!canShoot(s, foe) || me.invulnerableRoundsLeft)) return fallback;
      const aim = contest && (repeats || urgent || tie < 0.8) ? shotAt(flag.position) : undefined;
      // 持旗者可能在兩格來回躲子彈，雙方都有動作卻永遠無法推進。
      // 只在同一次持旗反覆回到原格時，從安全出口中選走得最少的方向。
      if (!mine || !s.flagIdleRounds) visits.clear();
      if (mine) {
        const count = (p: Position) => visits.get(geo.key(p)) ?? 0;
        visits.set(geo.key(from), count(from) + 1);
        if (s.flagIdleRounds >= 10 && count(from) >= 3 && Math.abs(from.x - s.map.spawnPoints[me.team].x) > 1) {
          const exits = legalActions(s, me, config, geo).filter(a => a.type === 'move' &&
            safeEscape(from, landing(a, from), me, foe, s, geo, config));
          exits.sort((a, b) => count(landing(a, from)) - count(landing(b, from)));
          if (exits.length) return exits[0]!;
        }
      }
      // 有餘裕才選下一旗較易接應的得分格。決勝分、時間緊迫或受威脅時不額外繞路。
      if (mine && Math.abs(from.x - s.map.spawnPoints[me.team].x) > 1 &&
          s.flagIdleRounds < 5 && s.scores[me.team] < config.winningScore - 1 &&
          s.round < config.regularMaxRounds - 12) {
        board ??= arena(s.map, config, me.team, geo);
        routes ??= plans(board, board.us, board.them);
        const last = s.lastFlagSpawn ? board.key(s.lastFlagSpawn) : -1;
        const go = finish(board, board.read(s), routes.staging(last), 5 - s.flagIdleRounds);
        if (go) return actionOf(go);
      }
      const chase = theirs && repeats < 2 ? intercept(s, me, foe, geo, config) : undefined;
      const plan = aim ?? chase ?? fallback;
      if (plan.type === 'shoot' || plan.type === 'moveShoot') lastShot = s.round;
      // 剛截到旗，直走仍在原持旗者的直射線內時，先側移一格。
      if (mine && lastShot === s.round - 1 && plan.type === 'move' && canShoot(s, foe) && !me.invulnerableRoundsLeft) {
        const rays = geo.shotsFor(shootRangeOf(foe, config))[geo.key(enemy)]!;
        const forward = landing(plan, from);
        if (forward.x !== s.map.spawnPoints[me.team].x && forward.y === enemy.y && rays[geo.key(forward)]! >= 0) {
          const sidestep = legalActions(s, me, config, geo).filter(a =>
            a.type === 'move' && landing(a, from).y !== from.y && !samePosition(landing(a, from), enemy));
          if (sidestep.length) return sidestep[Math.floor(tie * sidestep.length)]!;
        }
      }
      // 持旗直線返家可能被追兵預射，優先找能前進的掩體。
      if (mine && !repeats && fallback.type === 'move' && !safeEscape(from, landing(fallback, from), me, foe, s, geo, config)) {
        const homeX = s.map.spawnPoints[me.team].x;
        const covered = legalActions(s, me, config, geo).find(a => {
          const q = landing(a, from);
          return a.type === 'move' && Math.abs(q.x - homeX) <= Math.abs(from.x - homeX) &&
            safeEscape(from, q, me, foe, s, geo, config);
        });
        if (covered) return covered;
      }
      return plan;
    }

    // 離開交戰範圍時沿用尋路。近距離只展開一回合，避免推演隱藏旗點。
    if (flag.status !== 'carried' && flag.status !== 'onGround') return fallback;
    if (Math.abs(from.x - enemy.x) + Math.abs(from.y - enemy.y) > 3) return fallback;
    const candidates = (actor: Character, rival: Character) =>
      prune(legalActions(s, actor, config, geo), s, actor, rival, geo, config);
    const homes = { A: scoringCells('A', s.map, config), B: scoringCells('B', s.map, config) };
    const home = (p: Position, c: Character) => Math.min(...homes[c.team].map(q => geo.distance(p, q, c.team)));
    const eta = home(enemy, foe);
    // 返家、踏旗、預射直線及守旗格的相對權重。其餘合法候選保留基本權重。
    const replies = candidates(foe, me).map(action => {
      const p = landing(action, enemy);
      let weight = 1;
      if (theirs && home(p, foe) < eta) weight = 16;
      if (flag.status === 'onGround' && samePosition(p, flag.position)) weight = 9;
      if (action.type === 'shoot' && mine && home(from, me) > 0) {
        const forward = step(from, me.team === 'A' ? 'left' : 'right');
        if (geo.shotsFor(shootRangeOf(foe, config))[geo.key(enemy)]![geo.key(forward)] === SHOT_DIRECTIONS.indexOf(action.direction)) weight = 10;
      }
      if (contest && action.type === 'shoot' && samePosition(step(enemy, action.direction), flag.position)) weight = 18;
      return { action, weight };
    });
    const total = replies.reduce((sum, r) => sum + r.weight, 0);
    let best = -Infinity;
    let choice = fallback;
    for (const action of candidates(me, foe)) {
      if (action.type === 'dropFlag') continue;
      let value = 0;
      for (const reply of replies) {
        const { state: next } = gs.resolveRound({ ...s, seed: 0, rngState: 0 },
          { [id]: action, [foe.id]: reply.action }, config);
        const self = next.characters.find(c => c.id === id)!;
        const other = next.characters.find(c => c.id !== id)!;
        let score = 150 * (next.scores[me.team] - next.scores[foe.team]) +
          7 * (self.hp - other.hp) + 12 * (Number(!other.position) - Number(!self.position));
        if (next.result) {
          score = next.result.winner === null ? 0 : next.result.winner === me.team ? 500 : -500;
        } else if (next.flag.status === 'carried') {
          const ours = next.flag.carrierId === id;
          const carrier = ours ? self : other;
          const guard = ours ? other : self;
          const p = carrier.position!;
          const steps = home(p, carrier);
          const escape = legalActions(next, carrier, config, geo).some(a => {
            const q = landing(a, p);
            return home(q, carrier) < steps && safeEscape(p, q, carrier, guard, next, geo, config);
          });
          score += (ours ? 1 : -1) * (48 - 4 * steps + (escape ? 12 : 0));
        } else if (next.flag.status === 'onGround' && self.position) {
          score -= 3 * distance(self.position, next.flag.position);
        }
        if (self.moveShootCooling || self.overheated) score -= 2;
        value += score * reply.weight / total;
      }
      if (JSON.stringify(action) === JSON.stringify(fallback)) value += urgent ? 1 : 2;
      if (repeats >= 2 && samePosition(landing(action, from), from)) value -= repeats * 2;
      value += fnv1a(tie + JSON.stringify(action)) / 2 ** 32 * (repeats ? 4 : 0.5);
      if (value > best) {
        choice = action;
        best = value;
      }
    }
    return choice;
  };
}
