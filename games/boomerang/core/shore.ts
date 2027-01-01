import { settings as c } from './config.ts'
import { add, dist, dot, ground, length, scale, sub, unit, wall } from './geometry.ts'
import { aroundWall, distanceToAxis, foot } from './capsule.ts'
import { outline, type Terrain } from './terrain.ts'
import { skyFaces } from './sky.ts'
import type { Vec } from './types.ts'

const eps = 1e-9
type Segment = [Vec, Vec]
const cross = (a: Vec,b: Vec) => a.x*b.y-a.y*b.x
export function standable(pos: Vec, size: Vec, map: Terrain) {
  return ground(pos,size,map.id) && map.walls.every(w => distanceToAxis(pos,w) >= w.r+c.radius-eps)
}

// 所有可站邊界都是線段或端圓的一部分。入選場地的身體擴張牆彼此分離。
// 最近點必在垂足、圓弧徑向點、端點或兩條邊界的交點，最後用完整條件濾掉延長線。
export function nearestBank(pos: Vec, size: Vec, map: Terrain) {
  if (standable(pos,size,map)) return pos
  let best: Vec | undefined, distance = Infinity
  function consider(p: Vec) {
    const d = dist(pos,p)
    if (d > distance+eps || !standable(p,size,map)) return
    // 非中心等距時取相對於落點的方向，換邊後仍取對角點。
    const sign = pos.x < 0 || (!pos.x && pos.y < 0) ? -1 : 1
    if (!best || d < distance-eps || (Math.abs(p.x-best.x) > eps ?
      sign*(p.x-best.x) < 0 : sign*(p.y-best.y) < 0)) {
      best = p
      distance = d
    }
  }
  const segments: Segment[] = []
  function loop(points: Vec[]) {
    for (const [i,p] of points.entries()) segments.push([p,points[(i+1)%points.length]!])
  }
  if (map.id === 'sky-1') {
    // 無牆的三塊地已依縮圈裁成凸面。垂足包含端點，無須再列線段交點。
    for (const face of skyFaces(size)) for (const [i,a] of face.entries()) {
      consider(foot(pos,a,face[(i+1)%face.length]!))
    }
    if (!best) throw Error('浮空島無可站立處')
    return best
  }
  loop(outline(size))
  for (const {left,right,top,bottom} of map.holes) {
    loop([{x:left,y:top},{x:right,y:top},{x:right,y:bottom},{x:left,y:bottom}])
  }
  for (const {a,b,r} of map.walls) {
    const axis = sub(b,a)
    if (!length(axis)) continue
    const normal = scale(unit({x:-axis.y,y:axis.x}),r+c.radius)
    for (const sign of [-1,1]) segments.push([add(a,normal,sign),add(b,normal,sign)])
  }
  for (const [i,[a,b]] of segments.entries()) {
    consider(a)
    consider(b)
    consider(foot(pos,a,b))
    const d = sub(b,a)
    for (let j=0; j<i; j++) {
      const [u,v] = segments[j]!, e = sub(v,u), den = cross(d,e)
      if (Math.abs(den) < eps) continue
      const t = cross(sub(u,a),e)/den, s = cross(sub(u,a),d)/den
      if (t >= -eps && t <= 1+eps && s >= -eps && s <= 1+eps) consider(add(a,d,t))
    }
  }
  for (const {a,b,r} of map.walls) {
    const radius = r+c.radius
    for (const center of dist(a,b) ? [a,b] : [a]) {
      const delta = sub(pos,center)
      consider(add(center,length(delta) ? unit(delta) : {x:1,y:0},radius))
      for (const [u,v] of segments) {
        const direction = unit(sub(v,u))
        const q = add(u,direction,dot(sub(center,u),direction))
        const h = radius**2-dist(q,center)**2
        if (h < -eps) continue
        for (const sign of [-1,1]) consider(add(q,direction,sign*Math.sqrt(Math.max(0,h))))
      }
    }
  }
  if (!best) throw Error('場地無可站立處')
  return best
}

// 鏢可以越過缺口和已塌地面，仍需避開所有實牆。先試直線，再走牆外切點的最短折線。
// 外切點略微離牆，讓貼著圓弧的起點也能接上，並對每一段做連續碰撞檢查。
export function bankPath(from: Vec, size: Vec, map: Terrain): Vec[] | null {
  const to = nearestBank(from,size,map)
  if (dist(from,to) <= c.shoreReach+eps && wall(to,sub(from,to),0,map.id).time === Infinity) return null
  const clear = (a: Vec,b: Vec) => wall(a,sub(b,a),c.blade-eps,map.id).time === Infinity
  if (clear(from,to)) return [from,to]
  const nodes = [from,to,...map.walls.flatMap(w => aroundWall(w,c.blade+1e-6,16))]
  const cost = nodes.map((_,i) => i===0 ? 0 : Infinity)
  const prev = nodes.map(()=>-1)
  const seen = new Set<number>()
  for (;;) {
    let current = -1, best = Infinity
    for (const [i,d] of cost.entries()) {
      if (!seen.has(i) && d < best) { current = i; best = d }
    }
    if (current < 0) throw Error('落鏢無法繞牆回岸')
    if (current === 1) break
    seen.add(current)
    const a = nodes[current]!
    for (const [i,b] of nodes.entries()) {
      if (seen.has(i)) continue
      const d = best + dist(a,b)
      if (d < cost[i]! && clear(a,b)) { cost[i] = d; prev[i] = current }
    }
  }
  const path: Vec[] = []
  for (let i=1; i>=0; i=prev[i]!) path.push(nodes[i]!)
  return path.reverse()
}
