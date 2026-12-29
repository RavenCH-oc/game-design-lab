import { planePoint } from './plane.ts'
import { settings as c } from '../index.ts'
import type { Fighter, Passage, Seat, Vec } from '../index.ts'
import { add, dist, scale, sub, unit, wall } from '../core/geometry.ts'
import { getTerrain, type FieldId } from '../core/maps.ts'
import { isTerrainId } from '../core/terrain.ts'

export type Area = { x: number, y: number, width: number, height: number }
type Axes = { portrait: boolean, tilt: number }
export type Camera = Axes & { origin: Vec, zoom: number, area: Area }
export const verticalPitch = 0.84

// 白模保留開場的完整畫幅，縮圈後仍能看見圈外擋鏢的實體。上緣多留角色與鏢的高度。
export function terrainFit(area: Area, touch: boolean, portrait: boolean, field: Vec): Camera {
  const { x, y, width, height } = area
  const span = field.x * 2, cross = field.y * 2
  const zoom = Math.max(1, portrait ?
    Math.min(height / (span + 2.36), width * verticalPitch / (cross + 1.42)) :
    Math.min(width / (span + 1.42), height / (cross * (touch ? 0.70 : 0.74) + 2.2)))
  const tilt = portrait ? 1 / verticalPitch :
    touch ? Math.max(0.70, Math.min(0.92, (height / zoom - 2.2) / cross)) : 0.74
  return { area, zoom, tilt, portrait, origin: { x: x + width / 2, y: y + height / 2 + zoom * 0.32 } }
}

export function fit(area: Area, touch: boolean, portrait: boolean, mapId?: FieldId): Camera {
  if (isTerrainId(mapId)) return terrainFit(area, touch, portrait, getTerrain(mapId).stages[0]!)
  const { x, y, width, height } = area
  const long = portrait ? height : width, short = portrait ? width : height
  const field = c.stages[0]
  // 保留邊緣角色和側壁。只改相機俯角，世界座標及碰撞半徑都不變。
  const span = field.x * 2 + 1.25, cross = field.y * 2 + (portrait ? 1.2 : 1.5)
  const zoom = Math.max(1, touch ? Math.min(long / span, short / (cross * 0.70))
    : Math.min(long / 19.8, short / 10.9))
  const tilt = touch ? Math.max(0.70, Math.min(0.98, short / (cross * zoom))) : 0.74
  const origin = { x: x + width / 2, y: y + height / 2 - (touch ? 0 : zoom * 0.18) }
  return { origin, zoom, tilt, portrait, area }
}

// 海風版直式以螢幕短邊定尺度，保持圓形底座在三維相機下的自然長寬比。
// 只改視窗到世界的映射，2D 回退和 3D 共用；原版投影仍由 fit 重現。
export function battleFit(area: Area, touch: boolean, portrait: boolean, mapId?: FieldId): Camera {
  if (!portrait || isTerrainId(mapId)) return fit(area, touch, portrait, mapId)
  const zoom = Math.max(1, Math.min(area.height / 19.8, area.width * verticalPitch / 13.2))
  return { area, zoom, tilt: 1 / verticalPitch, portrait,
    origin: { x: area.x + area.width / 2, y: area.y + area.height / 2 - zoom * 0.18 } }
}

// 直式把世界的 +x 轉到畫面上方，+y 轉向右。點和位移共用同一組基底。
export function project(p: Vec, axes: Axes) {
  const y = p.y * axes.tilt
  return axes.portrait ? { x: y, y: -p.x } : { x: p.x, y }
}
export function unproject(p: Vec, axes: Axes) {
  return axes.portrait ? { x: -p.y, y: p.x / axes.tilt } : { x: p.x, y: p.y / axes.tilt }
}
export function screenPoint(camera: Camera, position: Vec) {
  return add(camera.origin, project(position, camera), camera.zoom)
}

// Canvas 筆畫以路徑為中心。整條色帶連同內側深線都放在有效範圍內。
export function edgeBand(radius: number, zoom: number) {
  const width = Math.min(0.115, Math.max(0.052, 1.9 / zoom))
  const path = radius - width/2
  return { width, path, inner:radius-width }
}
export function worldPoint(camera: Camera, screen: Vec, delta = false) {
  const v = delta ? screen : sub(screen, camera.origin)
  return unproject(scale(v, 1 / camera.zoom), camera)
}

export function shotPreview(pos: Vec, dir: Vec, mapId?: FieldId) {
  const delta = scale(unit(dir), c.range)
  const hit = wall(pos, delta, c.blade, mapId)
  const t = Math.min(1, hit.time)
  return { end: add(pos, delta, t), blocked: hit.time <= 1, distance: c.range * t }
}

// 依事件提供的折線弧長內插，不直接切過障礙物。
export function bouncePoint(path: Vec[], progress: number) {
  let total = 0
  for (let i = 1; i < path.length; i++) total += dist(path[i - 1]!, path[i]!)
  let left = progress * total
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!, n = dist(a, b)
    if (n > 0 && left <= n) return add(a, sub(b, a), left / n)
    left -= n
  }
  return path.at(-1)!
}

// 兩個畫面共用岸邊短彈的地面投影。拾取範圍仍留在 end，演出不改鏢的位置。
export function droppedBlade(axes: Axes, end: Vec, tick: number, bounce?: { tick: number, path: Vec[] }) {
  if (!bounce) return { ground:end, center:end, lift:0 }
  const t = Math.max(0, Math.min(1, (tick - bounce.tick) / 12))
  const ground = bouncePoint(bounce.path, t)
  const lift = t < 1 ? 0.53 * Math.sin(Math.PI * t) : 0
  return { ground, center: add(ground, unproject({x:0,y:-lift * axes.tilt}, axes)), lift }
}

// 柱後的活動角色與鏢都需要看得見。岸邊彈回時取同一刻的鏢心，地面拾取圈仍留在終點。
export function coverPoints(axes: Axes, players: readonly Fighter[], tick: number,
  bounces: Partial<Record<Seat, { tick: number, path: Vec[] }>>, height=0, reading?: Pick<Passage,'owner'|'blade'>) {
  const points: Vec[] = []
  for (const { id, pos, blade } of players) {
    points.push(pos)
    if (blade.phase !== 'held') points.push(blade.phase === 'down' && bounces[id] ?
      droppedBlade(axes, blade.pos, tick, bounces[id]).center :
      blade.phase==='down' ? blade.pos : planePoint(reading?.owner===id ? reading.blade : blade.pos,axes,height))
  }
  return points
}

// 超出可視區時沿原方向找畫面邊緣，避免逐軸裁切改變畫面中的瞄準角度。
export function onScreen(camera: Camera, start: Vec, end: Vec, margin: number) {
  const a = screenPoint(camera, start), d = sub(screenPoint(camera, end), a)
  const { x, y, width, height } = camera.area
  function edge(pos: number, diff: number, lo: number, hi: number) {
    if (diff === 0) return Infinity
    return ((diff < 0 ? lo + margin : hi - margin) - pos) / diff
  }
  const t = Math.max(0, Math.min(1, edge(a.x, d.x, x, x + width), edge(a.y, d.y, y, y + height)))
  return { pos: add(start, sub(end, start), t), clipped: t < 1 }
}
