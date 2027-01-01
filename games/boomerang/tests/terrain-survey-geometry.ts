import { settings as c } from '../core/config.ts'
import { outline, type Pit, type Stage } from '../core/terrain.ts'
import type { Vec } from '../core/types.ts'
import type { Shape } from './terrain-survey-cases.ts'

// 獨立以線段最近距離檢查任意預篩案，避免用運行期 ID 替換配置。
const eps = 1e-9
const resolution = 10
export const spacing = 1/resolution
export const round = (n: number) => +n.toFixed(4)
export const opposite = ({x,y}: Vec) => ({x:-x,y:-y})
const cross = (a: Vec, b: Vec, p: Vec) => (b.x-a.x)*(p.y-a.y) - (b.y-a.y)*(p.x-a.x)
function pointDistance(p: Vec, a: Vec, b: Vec) {
  const x = b.x-a.x, y = b.y-a.y, d = x*x+y*y
  const t = d ? Math.max(0, Math.min(1, ((p.x-a.x)*x + (p.y-a.y)*y)/d)) : 0
  return (p.x-a.x-x*t)**2 + (p.y-a.y-y*t)**2
}
export function distance2(p: Vec, q: Vec, a: Vec, b: Vec) {
  if (p === q) return pointDistance(p,a,b)
  if (cross(p,q,a)*cross(p,q,b) < 0 && cross(a,b,p)*cross(a,b,q) < 0) return 0
  return Math.min(pointDistance(p,a,b), pointDistance(q,a,b), pointDistance(a,p,q), pointDistance(b,p,q))
}

export function blocked(s: Shape, p: Vec, q: Vec, radius: number) {
  for (const w of s.walls) if (distance2(p,q,w.a,w.b) < (w.r+radius)**2-eps) return true
  return false
}

function crosses(h: Pit, p: Vec, q: Vec, pad: number) {
  const left = h.left-pad+eps, right = h.right+pad-eps, top = h.top-pad+eps, bottom = h.bottom+pad-eps
  if (Math.max(p.x,q.x) <= left || Math.min(p.x,q.x) >= right ||
      Math.max(p.y,q.y) <= top || Math.min(p.y,q.y) >= bottom) return false
  if (p.x === q.x || p.y === q.y) return true
  const x1 = (left-p.x)/(q.x-p.x), x2 = (right-p.x)/(q.x-p.x)
  const y1 = (top-p.y)/(q.y-p.y), y2 = (bottom-p.y)/(q.y-p.y)
  return Math.max(0,Math.min(x1,x2),Math.min(y1,y2)) < Math.min(1,Math.max(x1,x2),Math.max(y1,y2))
}

export function pitCrossing(s: Shape, p: Vec, q: Vec, pad = 0) {
  for (const h of s.holes) if (crosses(h,p,q,pad)) return true
  return false
}

// 一段凸牆或坑與外框的每條邊最多交一段。扣掉被同一個障礙覆蓋的共用頂點，
// 就得到邊界上分離的接觸段數。若跨兩段，可能切出比格距更小的孤角。
export function contacts(s: Shape, stage: Stage) {
  const polygon = outline(stage)
  function arcs(hit: (a:Vec,b:Vec) => boolean) {
    let edges = 0, vertices = 0
    for (const [i,p] of polygon.entries()) {
      if (hit(p,polygon[(i+1)%polygon.length]!)) edges++
      if (hit(p,p)) vertices++
    }
    return edges-vertices
  }
  const walls = s.walls.map(w => arcs((a,b) => distance2(a,b,w.a,w.b) < (w.r+c.radius)**2-eps))
  const pits = s.holes.map(h => arcs((a,b) => crosses(h,a,b,0)))
  return [...walls,...pits]
}

export function obstacles(s: Shape) {
  const { walls, holes } = s
  const margins: number[] = []
  for (const [i,w] of walls.entries()) {
    for (const v of walls.slice(i+1)) {
      margins.push(Math.sqrt(distance2(w.a,w.b,v.a,v.b))-w.r-v.r-2*c.radius)
    }
    for (const h of holes) {
      const corners = [{x:h.left,y:h.top}, {x:h.right,y:h.top},
        {x:h.right,y:h.bottom}, {x:h.left,y:h.bottom}]
      const d = crosses(h,w.a,w.b,0) ? 0 : Math.sqrt(Math.min(...corners.map((p,k) =>
        distance2(p,corners[(k+1)%4]!,w.a,w.b))))
      margins.push(d-w.r-c.radius)
    }
  }
  for (const [i,h] of holes.entries()) for (const k of holes.slice(i+1)) {
    margins.push(Math.hypot(Math.max(0,h.left-k.right,k.left-h.right),Math.max(0,h.top-k.bottom,k.top-h.bottom)))
  }
  return { disjoint:margins.every(d=>d>eps), separation:margins.length ? round(Math.min(...margins)) : null }
}

// 可走格的外框為凸形。兩端在其中，整段必留在其中。保守檢查把矩形坑角也向外擴成直角。
function pass(s: Shape, p: Vec, q: Vec, pad: number) {
  return !pitCrossing(s,p,q,pad) && !blocked(s,p,q,c.radius+pad)
}
export function clear(s: Shape, stage: Stage, p: Vec, from = p, pad = 0) {
  const x = Math.abs(p.x), y = Math.abs(p.y)
  return x <= stage.x-pad+eps && y <= stage.y-pad+eps &&
    x+y <= stage.x+stage.y-(stage.cut ?? 0)-pad*Math.SQRT2+eps && pass(s,p,from,pad)
}

export function flood(s: Shape, stage: Stage, pad: number) {
  const nx = Math.floor(stage.x*resolution), ny = Math.floor(stage.y*resolution)
  const width = nx*2+1, height = ny*2+1
  const points = Array.from({length:width*height}, (_,i) => ({
    x: (i%width-nx)/resolution, y: (Math.floor(i/width)-ny)/resolution,
  }))
  const free = points.map(p => clear(s,stage,p,p,pad))
  const sizes: number[] = []
  for (let i=0; i<free.length; i++) if (free[i]) {
    const queue = [i]
    free[i] = false
    for (let k=0; k<queue.length; k++) {
      const a = queue[k]!
      for (const b of [a-1, a+1, a-width, a+width]) {
        if (free[b] && Math.abs(a%width - b%width)<=1 && pass(s,points[a]!,points[b]!,pad)) {
          queue.push(b)
          free[b] = false
        }
      }
    }
    sizes.push(queue.length)
  }
  return sizes.sort((a,b) => b-a)
}

// 列出 x=0 截線上的連續可走區間。由出生點測量時，沿直線接近所測的每個點。
export function midline(s: Shape, stage: Stage, from?: Vec) {
  const runs: [number,number][] = []
  const n = Math.floor(stage.y*resolution)
  let last: Vec | undefined
  for (let i=-n; i<=n; i++) {
    const p = {x:0,y:i/resolution}
    if (!clear(s,stage,p,from)) { last = undefined; continue }
    if (last && pass(s,last,p,0)) runs.at(-1)![1] = p.y
    else runs.push([p.y,p.y])
    last = p
  }
  return runs
}
