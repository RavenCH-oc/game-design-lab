import type { Vec } from './types.ts'
import type { Capsule } from './terrain.ts'

const eps = 1e-9

export function foot(p: Vec, a: Vec, b: Vec): Vec {
  const x = b.x - a.x, y = b.y - a.y, n = x*x + y*y
  const t = n ? Math.max(0, Math.min(1, ((p.x-a.x)*x + (p.y-a.y)*y) / n)) : 0
  return { x:a.x + t*x, y:a.y + t*y }
}

export function distanceToAxis(p: Vec, w: Capsule) {
  const q = foot(p, w.a, w.b)
  return Math.hypot(p.x-q.x, p.y-q.y)
}

// 以閔可夫斯基和把身體或鏢縮為一點。端圓和兩條有限長側邊取首撞，
// 回傳碰撞時的軸上垂足，讓原滑牆解法可共用同一條法線。
export function capsuleHit(p: Vec, d: Vec, radius: number, walls: readonly Capsule[]) {
  let time = Infinity, center: Vec | undefined
  const speed2 = d.x*d.x + d.y*d.y
  if (speed2 < 1e-24) return { time, center }
  for (const w of walls) {
    const { a,b } = w, r = w.r + radius
    if (Math.min(p.x,p.x+d.x) > Math.max(a.x,b.x)+r+eps ||
        Math.max(p.x,p.x+d.x) < Math.min(a.x,b.x)-r-eps ||
        Math.min(p.y,p.y+d.y) > Math.max(a.y,b.y)+r+eps ||
        Math.max(p.y,p.y+d.y) < Math.min(a.y,b.y)-r-eps) continue
    const near = foot(p,a,b)
    const x = p.x-near.x, y = p.y-near.y
    // 凸形外沿切線或離牆方向行進時，不能再被同一牆的另一端攔下。
    if (x*d.x + y*d.y >= -1e-13) continue
    if (x*x+y*y <= r*r + 1e-12) return { time:0, center:near }

    const ex = b.x-a.x, ey = b.y-a.y, span = Math.hypot(ex,ey)
    if (span) {
      const nx = -ey/span, ny = ex/span
      const offset = (p.x-a.x)*nx + (p.y-a.y)*ny, speed = d.x*nx+d.y*ny
      if (offset*speed < 0) {
        const t = (Math.sign(offset)*r-offset)/speed
        if (t >= 0 && t <= 1+eps && t < time) {
          const u = ((p.x-a.x+t*d.x)*ex+(p.y-a.y+t*d.y)*ey)/(span*span)
          if (u >= 0 && u <= 1) {
            time = Math.min(1,t)
            center = { x:a.x+u*ex, y:a.y+u*ey }
          }
        }
      }
    }
    for (const q of span ? [a,b] : [a]) {
      const dx = p.x-q.x, dy = p.y-q.y
      const along = -(dx*d.x+dy*d.y)
      if (along <= 0) continue
      const cross = dx*d.y-dy*d.x
      const disc = speed2*r*r-cross*cross
      if (disc < -1e-13*speed2) continue
      const t = (along - Math.sqrt(Math.max(0,disc)))/speed2
      if (t >= 0 && t <= 1+eps && t < time) {
        time = Math.min(1,t)
        center = q
      }
    }
  }
  return { time, center }
}

// 外切多邊形只用於尋路。兩端依牆軸定向，直邊的外切線也會連到端弧。
export function aroundWall({a,b,r}: Capsule, padding: number, sides: number): Vec[] {
  const points: Vec[] = []
  const angle = Math.atan2(b.y-a.y,b.x-a.x)
  const radius = (r+padding)/Math.cos(Math.PI/sides)
  for (let i=0; i<sides; i++) {
    const end = i<sides/2 ? b : a
    const theta = angle - Math.PI/2 + (i+0.5)*2*Math.PI/sides
    points.push({x:end.x+radius*Math.cos(theta), y:end.y+radius*Math.sin(theta)})
  }
  return points
}
