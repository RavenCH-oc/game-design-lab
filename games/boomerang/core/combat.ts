import { damageTime, passage, radii, type Passage } from './contact.ts'
import { gameInfo, settings as c } from './config.ts'
import { add, dist, dot, length, scale, sub, sweep, unit, wall } from './geometry.ts'
import { hold } from './actions.ts'
import type { Blade, Event, Fighter, Seat, Vec } from './types.ts'
import type { MapId } from './maps.ts'

function inArc(dir: Vec, offset: Vec) {
  return dot(dir, offset) >= Math.cos(c.arc) * length(offset)
}
export function strikes(p: Fighter, enemy: Fighter, kind: 'kick' | 'slash', mapId?: MapId) {
  const v = sub(enemy.pos, p.pos)
  return p.stance?.kind === kind && length(v) <= c[kind] &&
    inArc(p.stance.dir, v) && wall(p.pos, v, 0, mapId).time === Infinity
}

// 只處理去程與回程。回程會更新 b.dir，預估軌跡時傳入公開鏢的副本。
export function flight(b: Blade, target: Vec) {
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

// 每鏢先找整個場上的最早接觸。不能照敵人順序逐一推進同一把鏢。
export function fly(p: Fighter, players: readonly Fighter[], before: ReadonlyMap<Seat, Vec>,
  events: Event[], mapId?: MapId, radius: number = radii.A, trace?: Passage[]) {
  const b = p.blade, phase = b.phase
  if (phase === 'down' || phase === 'held') return null
  if (phase === 'hover') {
    if (trace && players.length === 2) {
      const enemy = players.find(q=>q.id !== p.id)!, start = before.get(enemy.id)!
      trace.push(passage(p.id,phase,'hover',b.pos,{x:0,y:0},start,sub(enemy.pos,start),radius,1))
    }
    if (++b.age === c.hover) { b.phase = 'back'; b.age = 0 }
    return null
  }
  const delta = flight(b, p.pos)
  const from = before.get(p.id)!
  const rock = wall(b.pos, delta, c.blade, mapId).time
  const caught = phase === 'back'
    ? sweep(b.pos, sub(delta, sub(p.pos, from)), from, c.radius + c.blade) : Infinity
  let block = Infinity, impact = Infinity
  const contacts: { id: Seat, hit: number, parry: number }[] = []
  for (const enemy of players) {
    if (p.id === enemy.id) continue
    const enemyFrom = before.get(enemy.id)!
    const relative = sub(delta, sub(enemy.pos, enemyFrom))
    const hit = damageTime(b.pos, relative, enemyFrom, radius)
    impact = Math.min(impact, hit)
    const contact = { id: enemy.id, hit, parry: Infinity }
    contacts.push(contact)
    if (enemy.stance?.kind !== 'slash') continue
    const t = sweep(b.pos, relative, enemyFrom, c.block)
    if (t !== Infinity) {
      const offset = add(sub(b.pos, enemyFrom), relative, t)
      if (dot(offset, relative) < 0 && inArc(enemy.stance.dir, offset) &&
          wall(add(enemyFrom, sub(enemy.pos, enemyFrom), t), offset, 0, mapId).time === Infinity) {
        contact.parry = t
        block = Math.min(block, t)
      }
    }
  }
  const first = Math.min(rock, block, caught, impact)
  if (trace && players.length === 2) {
    const enemy = players.find(q=>q.id !== p.id)!, start = before.get(enemy.id)!
    const reason = first === Infinity ? 'clear' : first === rock ? 'wall' : first === block ? 'parry' :
      first === caught ? 'catch' : 'hit'
    trace.push(passage(p.id,phase,reason,b.pos,delta,start,sub(enemy.pos,start),radius,Math.min(1,first)))
  }
  b.pos = add(b.pos, delta, Math.min(1, first))
  if (first !== Infinity) {
    // 多個目標沿斜向鏡射時，數學上同時的根可能相差末幾位。雙人保持歷史的精確比較。
    const simultaneous = (time: number) => time === first || (players.length > 2 && Math.abs(time - first) <= 1e-9)
    if (simultaneous(rock) || simultaneous(block)) {
      b.phase = 'down'
      if (simultaneous(rock)) events.push({ type: 'wall', id: p.id })
      else for (const { id, parry } of contacts) if (simultaneous(parry)) events.push({ type: 'parry', id })
    } else if (simultaneous(caught)) {
      hold(p)
      events.push({ type: 'catch', id: p.id })
    } else return { phase, targets: contacts.filter(x => simultaneous(x.hit)).map(x => x.id) } as const
  } else if (++b.age === c.outgoing && phase === 'out') {
    b.phase = 'hover'
    b.age = 0
  }
  return null
}
