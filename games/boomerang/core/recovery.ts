import { settings as c, legacyPickup, legacyVersion, island2Version } from './config.ts'
import { getMap, getTerrain, type FieldId } from './maps.ts'
import { isTerrainId } from './terrain.ts'
import { bankPath, nearestBank, standable } from './shore.ts'
import { add, dist, dot, ground, length, sub, unit, wall } from './geometry.ts'
import type { State, Vec } from './types.ts'

const eps = 1e-9
const body = c.pillar + c.radius
const blade = c.pillar + c.blade

export function canStand(p: Vec, size: Vec, mapId?: FieldId) {
  if (isTerrainId(mapId)) return standable(p,size,getTerrain(mapId))
  return ground(p, size, mapId) && getMap(mapId).pillars.every(center => dist(p, center) >= body - eps)
}

// 五階場地的地面均可經中央通道及柱側繞行。可行域的邊界只有水平、垂直線段和柱的擴張圓弧。
// 距離極小值只會是原點、垂足、圓的徑向投影或端點。直接列舉，避免格點漏掉窄岸。
export function nearestStand(pos: Vec, size: Vec, mapId?: FieldId): Vec {
  if (isTerrainId(mapId)) return nearestBank(pos,size,getTerrain(mapId))
  if (canStand(pos, size, mapId)) return pos
  const { holes, pillars } = getMap(mapId)
  const xs = [pos.x, -size.x, size.x, ...holes.flatMap(h => [h.left, h.right])]
  const ys = [pos.y, -size.y, size.y, ...holes.flatMap(h => [h.top, h.bottom])]
  let best: Vec | undefined, distance = Infinity
  function consider(p: Vec) {
    if (!canStand(p, size, mapId)) return
    const d = dist(pos, p)
    if (!best || d < distance - eps || (Math.abs(d - distance) <= eps &&
      (p.x < best.x - eps || (Math.abs(p.x - best.x) <= eps && p.y < best.y)))) {
      distance = d
      best = p
    }
  }
  for (const x of xs) for (const y of ys) consider({ x, y })
  for (const center of pillars) {
    const delta = sub(pos, center)
    consider(add(center, length(delta) ? unit(delta) : { x: -1, y: 0 }, body))
    for (const x of xs) {
      const dy = body * body - (x - center.x) ** 2
      if (dy >= 0) for (const sign of [-1, 1]) consider({ x, y: center.y + sign * Math.sqrt(dy) })
    }
    for (const y of ys) {
      const dx = body * body - (y - center.y) ** 2
      if (dx >= 0) for (const sign of [-1, 1]) consider({ x: center.x + sign * Math.sqrt(dx), y })
    }
  }
  if (!best) throw Error('場地無可站立處')
  return best
}

export function canPickUp(owner: Vec, pos: Vec, version: State['version'], mapId?: FieldId) {
  const distance = dist(owner, pos)
  // 前兩版保留各自的邊界容差。新版只檢查實柱，坑和場地外緣不遮斷拾取。
  if (version === legacyVersion) return distance <= legacyPickup
  if (version === island2Version) return distance <= legacyPickup + eps
  return distance <= c.groundPickup + eps && wall(owner, sub(pos, owner), 0, mapId).time === Infinity
}

// 縮圈可能把最近岸線移到柱的另一側。以短側外切折線繞過實柱，供畫面逐段播放。
// 入選配置的柱群彼此分離，落點到最近岸邊至多需繞一柱。換圖時須重驗整段折線。
export function recoveryPath(from: Vec, size: Vec, mapId?: FieldId): Vec[] | null {
  if (isTerrainId(mapId)) return bankPath(from,size,getTerrain(mapId))
  const to = nearestStand(from, size, mapId)
  if (dist(from, to) <= c.shoreReach + eps) return null
  const delta = sub(to, from)
  for (const center of getMap(mapId).pillars) {
    const t = Math.max(0, Math.min(1, dot(sub(center, from), delta) / dot(delta, delta)))
    if (dist(add(from, delta, t), center) >= blade - eps) continue
    const a = sub(from, center), b = sub(to, center)
    const angle = Math.atan2(a.y, a.x)
    const turn = Math.atan2(a.x * b.y - a.y * b.x, dot(a, b))
    const count = Math.max(1, Math.ceil(Math.abs(turn) / (Math.PI / 6)))
    const step = turn / count, r = (blade + eps) / Math.cos(step / 2)
    const path = [from]
    for (let i = 0; i < count; i++) {
      const theta = angle + (i + 0.5) * step
      path.push(add(center, { x: Math.cos(theta), y: Math.sin(theta) }, r))
    }
    return [...path, to]
  }
  return [from, to]
}
