import { createGeometry } from '../playtest/dist/eight/bots/codex/geometry.ts';
import { DIRECTIONS, SHOT_DIRECTIONS, shootRangeOf, type Action, type Team } from '../phase4/engine.ts';
import type { CtfConfig, GameMap, PublicGameState } from '../playtest/rules.ts';

// 只推演 GS 的公開雙人局面。不生成事件或抽旗，未知點留作 -1。
export interface Player {
  pos: number; hp: number; shots: number; cold: boolean; shield: number; down: number;
}

export interface Node {
  me: Player; foe: Player;
  owner: number; // 1 自己、-1 對方、0 無人
  flag: number; delay: number; idle: number;
  round: number; score: number; against: number; kos: number;
  winner: number | null;
}

export interface Choice {
  to: number;
  shot: number; // SHOT_DIRECTIONS 索引，-1 無
  walk: number; // DIRECTIONS 索引，-1 無
  drop: boolean;
}

export function actionOf(a: Choice): Action {
  if (a.drop) return { type: 'dropFlag' };
  if (a.walk < 0) return a.shot < 0 ? { type: 'stay' } : { type: 'shoot', direction: SHOT_DIRECTIONS[a.shot]! };
  const direction = DIRECTIONS[a.walk]!;
  return a.shot < 0 ? { type: 'move', direction } :
    { type: 'moveShoot', moveDirection: direction, shootDirection: DIRECTIONS[a.shot]! };
}

export function arena(map: GameMap, config: CtfConfig, team: Team) {
  const geo = createGeometry(map, config.shootRange);
  const { cells, key, next } = geo;
  const flags = map.safeFlagCells!.map(key);
  const side = (team: Team) => {
    const spawn = key(map.spawnPoints[team]);
    const home = cells.filter(p => p.x === map.spawnPoints[team].x);
    const distances = cells.map(p => {
      const row = new Int16Array(cells.length);
      for (let i = 0; i < cells.length; i++) row[i] = geo.distance(p, cells[i]!, team);
      return row;
    });
    const path = cells.map((p, i) => ({
      home: Math.min(...home.map(q => distances[i]![key(q)]!)),
      moves: next[i]!.flatMap((to, walk) => geo.canMove(p, walk, team) ? [{ to, walk, shot: -1, drop: false }] : []),
      dist: distances[i]!,
    }));
    return { team, spawn, path };
  };
  const us = side(team);
  const them = side(team === 'A' ? 'B' : 'A');
  const short = geo.shotsFor(shootRangeOf({ stationaryShots: 1 }, config));
  const rays = (p: Player) => (p.shots ? short : geo.shots)[p.pos]!;
  function read(s: PublicGameState): Node {
    const player = (t: Team) => {
      const c = s.characters.find(c => c.team === t)!;
      return { pos: c.position ? key(c.position) : key(map.spawnPoints[t]), hp: c.hp,
        shots: c.stationaryShots, cold: !!(c.overheated || c.moveShootCooling),
        shield: c.invulnerableRoundsLeft, down: c.respawnCountdown };
    };
    const f = s.flag;
    const mine = s.characters.find(c => c.team === team)!;
    return {
      me: player(team), foe: player(them.team),
      owner: f.status === 'carried' ? (f.carrierId === mine.id ? 1 : -1) : 0,
      flag: f.status === 'onGround' ? key(f.position) : f.status === 'announced' ? key(f.nextPosition) : -1,
      delay: f.status === 'announced' ? f.roundsLeft : 0, idle: s.flagIdleRounds,
      round: s.round, score: s.scores[team], against: s.scores[them.team],
      kos: s.knockdowns[team] - s.knockdowns[them.team],
      winner: s.result ? (s.result.winner === null ? 0 : s.result.winner === team ? 1 : -1) : null,
    };
  }

  // 每條射線只列一次。走入地面旗格的移射必定取消，已有同落點的純移動。
  function choices(s: Node, own: boolean): Choice[] {
    const [p, q, a, b] = own ? [s.me, s.foe, us, them] as const : [s.foe, s.me, them, us] as const;
    const stay = { to: p.pos, walk: -1, shot: -1, drop: false };
    if (p.down) return [stay];
    const moves = a.path[p.pos]!.moves;
    const list = [stay, ...moves];
    if (s.owner === (own ? 1 : -1)) {
      list.push({ ...stay, drop: true });
    } else if (!p.cold && !q.down && !q.shield) {
      const targets = b.path[q.pos]!.moves;
      const line = rays(p);
      let seen = 0;
      for (let i = -1; i < targets.length; i++) {
        const at = i < 0 ? q.pos : targets[i]!.to;
        const shot = line[at]!;
        if (shot >= 0 && !(seen & (1 << shot))) {
          list.push({ ...stay, shot });
          seen |= 1 << shot;
        }
        for (const move of moves) {
          if (!s.delay && move.to === s.flag) continue;
          const d = next[move.to]!.indexOf(at);
          if (d >= 0) list.push({ ...move, shot: d });
        }
      }
    }
    return list;
  }

  function advance(p: Player, pos: number, a: Choice, hit: boolean, spawn: number): Player {
    if (p.down === 1) return { pos: spawn, down: 0, hp: config.maxHp, shield: config.invulnerableRounds, shots: 0, cold: false };
    if (p.down) return { ...p, down: p.down - 1 };
    const hp = p.hp - (hit ? config.shotDamage : 0);
    if (!hp) return { pos: spawn, down: config.knockedDownRounds, hp, shield: 0, shots: 0, cold: false };
    const moved = p.pos !== pos;
    const fired = a.shot >= 0 && (moved || a.walk < 0);
    const shots = moved ? 0 : p.shots + Number(fired);
    return { pos, down: 0, hp, shield: Math.max(0, p.shield - 1), shots,
      cold: fired && (moved || shots % config.overheatThreshold === 0) };
  }
  function hits(p: Player, a: Choice, to: number, target: number) {
    if (a.shot < 0) return false;
    if (a.walk < 0) return rays(p)[target] === a.shot;
    return to !== p.pos && next[to]![a.shot] === target;
  }

  function resolve(s: Node, a: Choice, b: Choice): Node {
    const x = s.me, y = s.foe;
    const block = !x.down && !y.down && (a.to === b.to || (a.to === y.pos && b.to === x.pos));
    const i = block ? x.pos : a.to;
    const j = block ? y.pos : b.to;
    let flag = a.drop ? i : b.drop ? j : s.flag;
    let owner = a.drop || b.drop ? 0 : s.owner;
    const pickup = !s.delay && flag >= 0 ? (i === flag && i !== x.pos ? 1 : j === flag && j !== y.pos ? -1 : 0) : 0;
    if (pickup) owner = pickup;
    const point = owner > 0 && !us.path[i]!.home ? 1 : owner < 0 && !them.path[j]!.home ? -1 : 0;
    if (point) owner = 0;
    const hitX = !x.shield && hits(y, b, j, i);
    const hitY = !y.shield && hits(x, a, i, j);
    const steal = owner > 0 && hitX || owner < 0 && hitY;
    if (steal) owner = -owner;
    const me = advance(x, i, a, hitX, us.spawn);
    const foe = advance(y, j, b, hitY, them.spawn);
    const delta = Number(hitY && !foe.hp) - Number(hitX && !me.hp);
    const score = s.score + Number(point > 0);
    const against = s.against + Number(point < 0);
    const kos = s.kos + delta;
    const round = s.round + 1;
    let winner = null;
    if (score >= config.winningScore || against >= config.winningScore) winner = point;
    if (round === config.regularMaxRounds) winner = Math.sign(score - against || kos) || null;
    if (round > config.regularMaxRounds) {
      winner = point || delta || (round >= config.regularMaxRounds + config.overtimeMaxRounds ? 0 : null);
    }
    let idle = pickup || steal || point || s.delay || (flag < 0 && !owner) ? 0 : s.idle + 1;
    if (!owner && idle >= config.flagRerollRounds) {
      idle = 0;
      flag = -1;
    }
    return { me, foe, owner, flag: owner || point ? -1 : flag, delay: Math.max(0, s.delay - 1),
      idle, score, against, kos, round, winner };
  }
  return { cells, key, flags, us, them, next, rays, read, choices, resolve };
}
export type Arena = ReturnType<typeof arena>;
export type Side = Arena['us'];
