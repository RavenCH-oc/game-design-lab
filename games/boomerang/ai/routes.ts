import { settings as c } from '../core/config.ts'
import { add, bounds, crossesVoid, dist, dot, sub, unit, wall } from '../core/geometry.ts'
import { canStand } from '../core/recovery.ts'
import { aroundWall } from '../core/capsule.ts'
import { getMap, type FieldId } from '../core/maps.ts'
import { skyTurns } from '../core/sky.ts'
import type { Vec } from '../core/types.ts'

function clear(a: Vec, b: Vec, size: Vec, id?: FieldId) {
  // 取鏢用的最近站位可恰在柱面，避免浮點誤差把終點誤當成途中障礙。
  return wall(a, sub(b, a), c.radius, id).time >= 1 - 1e-9 && !crossesVoid(a, b, size, id)
}

// 在柱的外切多邊形和坑角之間找可步行的折線。只用於選擇行進方向，實際移動仍逐刻結算。
function graph(size: Vec, id?: FieldId) {
  const map = getMap(id)
  const { pillars, holes } = map
  const vertices: Vec[] = []
  const edge = 0.15, sides = 10, r = (c.pillar + c.radius + 0.04) / Math.cos(Math.PI / sides)
  if (id === 'sky-1') vertices.push(...skyTurns(edge))
  if ('walls' in map) {
    for (const w of map.walls) vertices.push(...aroundWall(w,c.radius+0.04,sides))
  }
  for (const p of pillars) {
    for (let i = 0; i < sides; i++) {
      const a = i * Math.PI * 2 / sides
      vertices.push(add(p, { x: Math.cos(a), y: Math.sin(a) }, r))
    }
  }
  for (const h of holes) for (const x of [h.left - edge, h.right + edge]) {
    for (const y of [h.top - edge, h.bottom + edge]) vertices.push({ x, y })
  }
  const nodes = vertices.filter(p => canStand(p, size, id))
  const links: [number, number][][] = nodes.map(() => [])
  for (const [i, a] of nodes.entries()) for (let j = 0; j < i; j++) {
    const b = nodes[j]!
    if (clear(a, b, size, id)) {
      const weight = dist(a, b)
      links[i]!.push([j, weight])
      links[j]!.push([i, weight])
    }
  }
  return { id, size, nodes, links }
}

// 這份快取只在同一局同一席共用。換地圖或縮圈就失效。
export function makeRoute(roundCorners = false) {
  let cache: ReturnType<typeof graph> | undefined
  return function route(pos: Vec, goal: Vec, move: Vec, tick: number, side: number, id?: FieldId) {
    const size = bounds(tick, id)
    if (clear(pos, goal, size, id)) return goal
    if (!cache || cache.id !== id || cache.size !== size) cache = graph(size, id)
    const { nodes, links } = cache
    const costs = nodes.map(n => clear(n, goal, size, id) ? dist(n, goal) : Infinity)
    const onward = nodes.map(() => -1)
    const seen = new Set<number>()
    for (;;) {
      let next = -1, best = Infinity
      for (let i = 0; i < nodes.length; i++) if (costs[i]! < best && !seen.has(i)) {
        next = i
        best = costs[i]!
      }
      if (next < 0) break
      seen.add(next)
      for (const [i, d] of links[next]!) if (costs[i]! > best + d) {
        costs[i] = best + d
        onward[i] = next
      }
    }
    let index = -1, cost = Infinity
    const axis = unit(sub(goal, pos))
    for (const [i, p] of nodes.entries()) {
      const d = dist(pos, p)
      if (!clear(pos, p, size, id)) continue
      const direction = unit(sub(p, pos))
      const bend = axis.x * direction.y - axis.y * direction.x
      const total = costs[i]! + d - 0.18 * dot(direction, move) - 0.09 * side * bend
      if (total < cost) { cost = total; index = i }
    }
    if (index < 0) return goal
    const firstTurn = nodes[index]!
    function visible(target: Vec) {
      if (!roundCorners || !crossesVoid(pos, target, size, id)) return target
      // 前瞻點在可走折線上，但連過去的直線可能切過坑角。先延伸至第一折點的方向，
      // 讓走位評分看到折點以外的進度。不能延伸時才試沿著可走的水平或垂直邊。
      const toward = unit(sub(target, pos))
      const axes = [{ x: Math.sign(toward.x), y: 0 }, { x: 0, y: Math.sign(toward.y) }]
      axes.sort((a, b) => dot(b, toward) - dot(a, toward))
      for (const dir of [unit(sub(firstTurn, pos)), ...axes]) {
        if (!dir.x && !dir.y) continue
        const candidate = add(pos, dir, 1.5)
        if (clear(pos, candidate, size, id)) return candidate
      }
      return firstTurn
    }
    // 只看最近折點，走過頭的代價會比原地停留還高。沿最佳折線取稍遠的瞄準點。
    let at = pos, ahead = 1.5
    while (index >= 0) {
      const p = nodes[index]!, distance = dist(at, p)
      if (distance > ahead) return visible(add(at, sub(p, at), ahead / distance))
      ahead -= distance
      at = p
      index = onward[index]!
    }
    return visible(add(at, sub(goal, at), Math.min(1, ahead / Math.max(1e-9, dist(at, goal)))))
  }
}
