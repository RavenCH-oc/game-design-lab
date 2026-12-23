import { gameInfo, settings as c } from './config.ts'
import { add, dist, dot, length, scale, sub, sweep, unit, wall } from './geometry.ts'
import { hold } from './actions.ts'
import type { Blade, Cause, Event, Fighter, Vec } from './types.ts'

function inArc(dir: Vec, offset: Vec) {
  return dot(dir, offset) >= Math.cos(c.arc) * length(offset)
}
export function strikes(p: Fighter, enemy: Fighter, kind: 'kick' | 'slash') {
  const v = sub(enemy.pos, p.pos)
  return p.stance?.kind === kind && length(v) <= c[kind] &&
    inArc(p.stance.dir, v) && wall(p.pos, v).time === Infinity
}

function flight(b: Blade, target: Vec) {
  if (b.phase === 'out') {
    // 線性速度於每刻中點取樣，總長正好等於射程。
    const mean = c.range * gameInfo.hz / c.outgoing
    const speed = c.launch + 2 * (mean - c.launch) * (b.age + 0.5) / c.outgoing
    return scale(b.dir, speed / gameInfo.hz)
  }
  b.dir = unit(sub(target, b.pos))
  const speed = Math.min(c.returnMax, c.returnBase + c.returnAccel * b.age / gameInfo.hz)
  return scale(b.dir, Math.min(dist(target, b.pos), speed / gameInfo.hz))
}

export function fly(p: Fighter, enemy: Fighter, from: Vec, enemyFrom: Vec, events: Event[]): Cause | null {
  const b = p.blade, phase = b.phase
  if (phase === 'down' || phase === 'held') return null
  if (phase === 'hover') {
    if (++b.age === c.hover) { b.phase = 'back'; b.age = 0 }
    return null
  }
  const delta = flight(b, p.pos)
  const relative = sub(delta, sub(enemy.pos, enemyFrom))
  const impact = sweep(b.pos, relative, enemyFrom, c.radius + c.blade)
  const rock = wall(b.pos, delta, c.blade).time
  const caught = phase === 'back'
    ? sweep(b.pos, sub(delta, sub(p.pos, from)), from, c.radius + c.blade) : Infinity
  let block = Infinity
  if (enemy.stance?.kind === 'slash') {
    const t = sweep(b.pos, relative, enemyFrom, c.block)
    if (t !== Infinity) {
      const offset = add(sub(b.pos, enemyFrom), relative, t)
      if (dot(offset, relative) < 0 && inArc(enemy.stance.dir, offset) &&
          wall(add(enemyFrom, sub(enemy.pos, enemyFrom), t), offset).time === Infinity) block = t
    }
  }
  const first = Math.min(rock, block, caught, impact)
  b.pos = add(b.pos, delta, Math.min(1, first))
  if (first !== Infinity) {
    if (first === rock || first === block) {
      b.phase = 'down'
      events.push(first === rock ? { type: 'wall', id: p.id } : { type: 'parry', id: enemy.id })
    } else if (first === caught) {
      hold(p)
      events.push({ type: 'catch', id: p.id })
    } else return phase
  } else if (++b.age === c.outgoing && phase === 'out') {
    b.phase = 'hover'
    b.age = 0
  }
  return null
}
