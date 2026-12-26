import { brakes, gameInfo, settings as c, type Brake } from './config.ts'
import { getMap, type MapId } from './maps.ts'
import type { Fighter, Landing, Vec } from './types.ts'

const eps = 1e-9
export const zero = (): Vec => ({ x: 0, y: 0 })
export const add = (a: Vec, b: Vec, k = 1): Vec => ({ x: a.x + k * b.x, y: a.y + k * b.y })
export const sub = (a: Vec, b: Vec) => add(a, b, -1)
export const scale = (a: Vec, k: number) => add(zero(), a, k)
export const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y
export const length = (a: Vec) => Math.hypot(a.x, a.y)
export const dist = (a: Vec, b: Vec) => length(sub(a, b))
export function unit(a: Vec) {
  const n = length(a)
  return n < eps ? zero() : scale(a, 1 / n)
}
// 收件與預覽共同保留近單位向量。再次除以幾乎等於 1 的長度會改變切線交點。
export function inputDirection(a: Vec, n = length(a)) {
  return Math.abs(n - 1) > 1e-12 ? unit(a) : a
}
export function approach(a: Vec, b: Vec, step: number) {
  const d = sub(b, a)
  return length(d) <= step ? b : add(a, unit(d), step)
}

// 實際步行、出手點預覽和陪練的煞停檢查共用同一刻的速度變化。
export function walkVelocity(vel: Vec, move: Vec | undefined, brake: Brake) {
  const moving = move && length(move) > 0
  return approach(vel, moving ? scale(move, c.run) : zero(),
    (moving ? c.acceleration : brakes[brake]) / gameInfo.hz)
}

export function launchPreview(p: Fighter, move: Vec, tick: number, brake: Brake, mapId?: MapId) {
  let pos = p.pos, vel = p.vel
  // 連招可能正在等待衝刺或近戰結束。只使用當前公開位置，不讀取對手或過去路徑。
  const dash = p.dash, path = [pos]
  const wait = Math.max(dash?.left ?? 0, p.stance?.left ?? 0)
  const ticks = p.stance?.kind === 'throw' ? p.stance.left : wait + c.windup
  for (let i = 1; i <= ticks; i++) {
    const size = bounds(tick + i)
    if (size.tick === tick + i && !inside(pos, size)) return { pos, fall: true }
    if (dash && i <= dash.left) {
      const next = dashStep(path, dash.dir, tick + i, i === dash.left, mapId)
      if (next.how === 'fall') return { pos: next.pos, fall: true }
      pos = next.pos
      vel = zero()
      continue
    }
    vel = walkVelocity(vel, move, brake)
    for (const next of slide(pos, scale(vel, 1 / gameInfo.hz), mapId)) {
      if (crossesVoid(pos, next, size, mapId)) return { pos: next, fall: true }
      pos = next
    }
  }
  return { pos, fall: false }
}

export function bounds(tick: number) {
  let size: typeof c.stages[number] = c.stages[0]
  for (const s of c.stages) if (tick >= s.tick) size = s
  return size
}
export const warning = (tick: number) => c.stages.find(s => s.tick > tick && s.tick <= tick + c.warning)
export const inside = (p: Vec, b: Vec) => Math.abs(p.x) <= b.x + eps && Math.abs(p.y) <= b.y + eps
export function ground(p: Vec, b: Vec, mapId?: MapId) {
  return inside(p, b) && !getMap(mapId).holes.some(h => p.x > h.left + eps && p.x < h.right - eps &&
    p.y > h.top + eps && p.y < h.bottom - eps)
}

// 線段與圓最早接觸的比例。移動目標可先相減兩者位移。
export function sweep(a: Vec, delta: Vec, center: Vec, r: number) {
  const q = sub(a, center)
  const d = dot(q, q) - r * r
  if (d <= eps) return 0
  const v = dot(delta, delta), k = dot(q, delta)
  const disc = k * k - v * d
  if (k >= 0 || v < eps * eps || disc < 0) return Infinity
  const t = (-k - Math.sqrt(disc)) / v
  return t <= 1 + eps ? Math.min(1, t) : Infinity
}

export function wall(a: Vec, delta: Vec, radius = 0, mapId?: MapId) {
  let time = Infinity
  let center: Vec | undefined
  for (const p of getMap(mapId).pillars) {
    if (dot(sub(a, p), delta) >= -eps) continue
    const t = sweep(a, delta, p, radius + c.pillar)
    if (t < time) { time = t; center = p }
  }
  return { time, center }
}

export function slide(a: Vec, delta: Vec, mapId?: MapId): Vec[] {
  const hit = wall(a, delta, c.radius, mapId)
  if (!hit.center) return [add(a, delta)]
  const at = add(a, delta, hit.time)
  const normal = unit(sub(at, hit.center))
  const tangent = scale(add(delta, normal, -dot(normal, delta)), 1 - hit.time)
  const t = Math.min(1, wall(at, tangent, c.radius, mapId).time)
  return [at, add(at, tangent, t)]
}

// 以矩形邊界切段，不靠固定採樣步長，保留斜向和極窄區段。
function cuts(a: Vec, d: Vec, b: Vec, mapId?: MapId) {
  const times = [0, 1]
  function cross(p: number, v: number, edge: number) {
    const t = (edge - p) / v
    if (t > 0 && t < 1) times.push(t)
  }
  cross(a.x, d.x, b.x); cross(a.x, d.x, -b.x)
  cross(a.y, d.y, b.y); cross(a.y, d.y, -b.y)
  for (const h of getMap(mapId).holes) {
    cross(a.x, d.x, h.left); cross(a.x, d.x, h.right)
    cross(a.y, d.y, h.top); cross(a.y, d.y, h.bottom)
  }
  return times.sort((x, y) => x - y)
}

function firstInterval(a: Vec, d: Vec, b: Vec, solid: boolean, mapId?: MapId) {
  const times = cuts(a, d, b, mapId)
  for (let i = 1; i < times.length; i++) {
    const lo = times[i - 1]!, hi = times[i]!
    if (hi - lo > eps && ground(add(a, d, (lo + hi) / 2), b, mapId) === solid) return lo
  }
  return Infinity
}
export function crossesVoid(a: Vec, end: Vec, b: Vec, mapId?: MapId) {
  return !ground(end, b, mapId) || firstInterval(a, sub(end, a), b, false, mapId) !== Infinity
}

function blockedShore(a: Vec, d: Vec, end: number, mapId?: MapId) {
  if (wall(a, d, c.radius, mapId).time >= end - eps) return false
  // 原圖保留舊回放的接觸時間判定。新配置的柱會在縮圈後貼近外緣，
  // 回溯滑牆切線時再驗整段最近距離，避免根號消去誤差把擦邊判成穿柱。
  if (!mapId || mapId === 'island-3') return true
  return getMap(mapId).pillars.some(center => {
    const t = Math.max(0, Math.min(end, dot(sub(center, a), d) / dot(d, d)))
    return dist(add(a, d, t), center) < c.pillar + c.radius - eps
  })
}

function shore(path: Vec[], b: Vec, mapId?: MapId) {
  let walked = 0
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, d = sub(path[i]!, a), len = length(d)
    if (len < eps) continue
    const t = firstInterval(a, d, b, true, mapId)
    if (blockedShore(a, d, Math.min(t, 1), mapId)) break
    if (t !== Infinity) return { pos: add(a, d, t), distance: walked + len * t }
    walked += len
    if (walked > c.dash * c.grace + eps) break
  }
  return { pos: path[0]!, distance: Infinity }
}

export function landing(path: Vec[], dir: Vec, b: Vec, mapId?: MapId): { pos: Vec, how: Landing } {
  const pos = path.at(-1)!
  if (ground(pos, b, mapId)) return { pos, how: 'safe' }
  const old = shore([...path].reverse(), b, mapId)
  const next = shore([pos, add(pos, dir, c.dash * c.grace + 1e-6)], b, mapId)
  const best = next.distance < old.distance - eps ? next : old
  return best.distance <= c.dash * c.grace + eps
    ? { pos: best.pos, how: 'fix' } : { pos, how: 'fall' }
}

export function dashStep(path: Vec[], dir: Vec, tick: number, last: boolean, mapId?: MapId) {
  path.push(...slide(path.at(-1)!, scale(dir, c.dash / c.duration), mapId))
  return last ? landing(path, dir, bounds(tick), mapId) : { pos: path.at(-1)!, how: 'safe' as const }
}

export function preview(pos: Vec, direction: Vec, tick: number, mapId?: MapId) {
  const dir = inputDirection(direction), path = [pos]
  for (let i = 1; i <= c.duration; i++) {
    const b = bounds(tick + i)
    if (b.tick === tick + i && !inside(path.at(-1)!, b)) {
      return { pos: path.at(-1)!, how: 'fall' as const, path }
    }
    const step = dashStep(path, dir, tick + i, i === c.duration, mapId)
    if (i === c.duration) return { ...step, path }
  }
  throw Error('衝刺長度須大於零')
}
