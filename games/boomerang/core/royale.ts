import { settings as c } from './config.ts'
import { hold } from './actions.ts'
import { strikes } from './combat.ts'
import { add, dot, length, scale, sub, unit, zero } from './geometry.ts'
import type { FieldId } from './maps.ts'
import type { Cause, Death, Event, Fighter, Seat, State, Vec } from './types.ts'

// 混戰獨立候選。判定碰到同一個目標的多道推力時，先取合力，再限制於一次踢擊的距離。
export function groupKicks(players: Fighter[], events: Event[], push: (p: Fighter, d: Vec) => void, mapId?: FieldId) {
  const vectors = new Map<Fighter, Vec[]>()
  for (const p of players) {
    if (p.stance?.kind !== 'kick') continue
    const aim = p.stance.dir
    const contacts = players.filter(q => p !== q && strikes(p, q, 'kick', mapId)).map(q => {
      const delta = sub(q.pos, p.pos), distance = length(delta)
      const dir = distance > 1e-9 ? unit(delta) : aim
      return { q, distance, dir, alignment: dot(dir, aim) }
    })
    if (!contacts.length) continue
    const nearest = Math.min(...contacts.map(hit => hit.distance))
    const close = contacts.filter(hit => hit.distance <= nearest + 1e-9)
    const alignment = Math.max(...close.map(hit => hit.alignment))
    // 極端等距又等角時，同一刻都受到這一腳影響，避免以席位破平手。
    for (const hit of close) if (hit.alignment >= alignment - 1e-9) {
      const list = vectors.get(hit.q) ?? []
      list.push(hit.dir)
      vectors.set(hit.q, list)
    }
    p.stance = null
    events.push({ type: 'push', id: p.id })
  }
  for (const p of players) {
    const forces = vectors.get(p)
    if (!forces) continue
    const v = forces.sort(compare).reduce((a, b) => add(a, b), zero())
    push(p, scale(v, c.force / Math.max(1, length(v))))
  }
}

function compare(a: Vec, b: Vec) { return a.x - b.x || a.y - b.y }

// 同一輪使用相同的起點解全部接觸，消除兩兩依席位推開造成的先後差。
// 完全重疊時先由本刻起點還原相對方向。累加順序依幾何固定，避免換席的浮點誤差。
export function groupBodies(players: Fighter[], before: ReadonlyMap<Seat, Vec>, push: (p: Fighter, d: Vec) => void) {
  const order = [...players].sort((a, b) => compare(a.pos, b.pos) || compare(before.get(a.id)!, before.get(b.id)!))
  // 四席排成一列同時撞柱最慢收斂。一般無碰撞的刻，檢查一輪即結束。
  for (let iteration = 0; iteration < 192; iteration++) {
    const changes = new Map<Fighter, Vec>()
    for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) {
      const a = order[i]!, b = order[j]!
      const delta = sub(b.pos, a.pos), d = length(delta)
      const overlap = 2 * c.radius - d
      if (overlap <= 1e-8) continue
      const axis = d > 1e-9 ? delta : sub(before.get(b.id)!, before.get(a.id)!)
      const dir = length(axis) > 1e-9 ? unit(axis) : { x: 1, y: 0 }
      changes.set(a, add(changes.get(a) ?? zero(), dir, -overlap / 2))
      changes.set(b, add(changes.get(b) ?? zero(), dir, overlap / 2))
    }
    if (!changes.size) break
    for (const [p, delta] of changes) if (length(delta) > 1e-10) push(p, delta)
  }
}

// 同刻多死因時先定優先序，避免射手席位或陣列順序影響死因。
const priority: readonly Cause[] = ['collapse', 'out', 'back', 'slash', 'kick', 'fall', 'leave']
export function firstCause(a: Cause, b: Cause) {
  return priority.indexOf(a) < priority.indexOf(b) ? a : b
}

export function settleRoyale(s: State, players: Fighter[], deaths: Death[], timeout: boolean) {
  for (const { id, cause } of deaths) {
    const p = players.find(f => f.id === id)!
    p.dead = cause
    p.dash = p.stance = null
    p.vel = zero()
    hold(p)
    delete s.pending[id]
    s.paths[id] = []
  }
  const living = players.filter(p => !p.dead)
  if (living.length > 1 && !timeout) return
  const reason = living.length > 1 ? 'time' : !living.length ? 'double' :
    deaths.map(d => d.cause).reduce(firstCause)
  s.result = { winner: living.length === 1 ? living[0]!.id : null, reason,
    deaths: players.flatMap(p => p.dead ? [{ id: p.id, cause: p.dead }] : []) }
}
