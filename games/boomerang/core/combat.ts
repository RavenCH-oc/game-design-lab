import { hoverTicks, rules, type Variant } from './series.ts'
import { damageTime, passage, radii, type Passage } from './contact.ts'
import { gameInfo, settings as c } from './config.ts'
import { add, dist, dot, length, scale, sub, sweep, unit, wall } from './geometry.ts'
import { hold } from './actions.ts'
import type { Blade, Event, Fighter, Seat, Vec } from './types.ts'
import type { FieldId } from './maps.ts'
import type { HitRule } from './terrain.ts'

function inArc(dir: Vec, offset: Vec) {
  return dot(dir, offset) >= Math.cos(c.arc) * length(offset)
}
export function strikes(p: Fighter, enemy: Fighter, kind: 'kick' | 'slash', mapId?: FieldId) {
  const v = sub(enemy.pos, p.pos)
  return p.stance?.kind === kind && !p.stance.spent && length(v) <= c[kind] &&
    inArc(p.stance.dir, v) && wall(p.pos, v, 0, mapId).time === Infinity
}

// 只處理去程與回程。回程會更新 b.dir，預估軌跡時傳入公開鏢的副本。
export function flight(b: Blade, target: Vec, series?: Variant) {
  if (b.phase === 'out') {
    // 線性速度於每刻中點取樣，總長正好等於射程。
    const {outgoing,launch}=rules(series)
    const mean = c.range * gameInfo.hz / outgoing
    const speed = launch + 2 * (mean - launch) * (b.age + 0.5) / outgoing
    return scale(b.dir, speed / gameInfo.hz)
  }
  b.dir = unit(sub(target, b.pos))
  const speed = Math.min(c.returnMax, c.returnBase + c.returnAccel * b.age / gameInfo.hz)
  return scale(b.dir, Math.min(dist(target, b.pos), speed / gameInfo.hz))
}

// 每鏢先找整個場上的最早接觸。不能照敵人順序逐一推進同一把鏢。
export function fly(p: Fighter, players: readonly Fighter[], before: ReadonlyMap<Seat, Vec>,
  events: Event[], mapId?: FieldId, radius: number = radii.A, trace?: Passage[], series?: Variant, hitRule?: HitRule) {
  const b = p.blade, phase = b.phase
  if (phase === 'down' || phase === 'held') return null
  if (phase === 'hover') {
    if (trace && players.length === 2) {
      const enemy = players.find(q=>q.id !== p.id)!, start = before.get(enemy.id)!
      trace.push(passage(p.id,phase,'hover',b.pos,{x:0,y:0},start,sub(enemy.pos,start),radius,1))
    }
    if (++b.age === hoverTicks(b)) { b.phase = 'back'; b.age = 0 }
    return null
  }
  const delta = flight(b, p.pos, series)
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
    // 無傷回程會穿過身體，但仍可能被刀擋下。
    const hit = b.harmless ? Infinity : damageTime(b.pos, relative, enemyFrom, radius)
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
  const stop = Math.min(rock, block, caught)
  const first = Math.min(stop, impact)
  if (trace && players.length === 2) {
    const enemy = players.find(q=>q.id !== p.id)!, start = before.get(enemy.id)!
    const reason = first === Infinity ? 'clear' : first === rock ? 'wall' : first === block ? 'parry' :
      first === caught ? 'catch' : 'hit'
    trace.push(passage(p.id,phase,reason,b.pos,delta,start,sub(enemy.pos,start),radius,Math.min(1,first)))
  }
  // 多個目標沿斜向鏡射時，數學上同時的根可能相差末幾位。雙人保持歷史的精確比較。
  const same = (time: number, at: number) => time === at || (players.length > 2 && Math.abs(time - at) <= 1e-9)
  const hit = first !== Infinity && !same(stop, first)
    ? { phase, targets: contacts.filter(x => same(x.hit, first)).map(x => x.id) } as const : null
  // 去程截在實際命中點。回程則用同一條掃掠的後段，仍依先後檢查牆、格擋和接住。
  const end = hit && hitRule === 'return' && phase === 'back' ? stop : first
  b.pos = add(b.pos, delta, Math.min(1, end))
  if (hit) {
    if (hitRule !== 'return') return hit
    events.push({ type: 'impact', id: p.id, ...hit })
    if (phase === 'out') {
      b.phase = 'back'
      b.age = 0
      return hit
    }
    b.harmless = true
  }
  if (end !== Infinity) {
    if (same(rock, end) || same(block, end)) {
      b.phase = 'down'
      delete b.harmless
      if (same(rock, end)) events.push({ type: 'wall', id: p.id })
      else for (const { id, parry } of contacts) if (same(parry, end)) {
        events.push({ type: 'parry', id })
        // 只有實際先擋下來鏢的刀才失去斬殺能力，仍保留姿態、格擋和原倒數。
        if (rules(series).spend) {
          const stance=players.find(q=>q.id===id)!.stance!
          stance.spent=true
        }
      }
    } else if (same(caught, end)) {
      hold(p)
      events.push({ type: 'catch', id: p.id })
    }
  } else if (++b.age === rules(series).outgoing && phase === 'out') {
    b.phase = 'hover'
    b.age = 0
  }
  return hit
}
