import { radii } from '../core/contact.ts'
import { gameInfo, settings as c } from '../core/config.ts'
import { add, bounds, clearance as edgeDistance, crossesVoid, dashStep, dist, dot, ground, length, scale, slide, sub, sweep, unit, walkVelocity, wall, zero } from '../core/geometry.ts'
import type { Fighter, Snapshot, Vec } from '../core/types.ts'
import { skyRegion } from '../core/sky.ts'
import type { Threat } from './forecast.ts'
import type { Profile } from './profiles.ts'

// 輸出前重查煞停距離，新手也不能因低頻率直接走出場。
export function stoppable(p: Fighter, move: Vec, world: Snapshot) {
  const { tick, brake, mapId } = world
  let pos = p.pos, vel = walkVelocity(p.vel, move, brake)
  for (let dt = 1; length(vel); dt++) {
    for (const end of slide(pos, scale(vel, 1 / gameInfo.hz), mapId)) {
      if (crossesVoid(pos, end, bounds(tick + dt, mapId), mapId)) return false
      pos = end
    }
    vel = walkVelocity(vel, undefined, brake)
  }
  return true
}

export type Motion = {
  world: Snapshot, self: Fighter, target: Threat, threats: Threat[], level: Profile,
  move: Vec, goal: Vec, distance: number, side: number, dodge: boolean,
  checkSegments?: boolean,
}

// 先延續上次輸入，反應時間後才換方向。衝刺不能靠無敵穿鏢，必須檢查整條路徑。
export function pathFor(m: Motion, toward: Vec, dash = false) {
  const { world: { tick, brake, mapId }, self, level, move } = m
  let pos = self.pos, vel = self.vel
  const path = [pos], air = [pos]
  for (let t = 1; t <= level.horizon; t++) {
    const chosen = t - level.delay
    const current = self.dash && t <= self.dash.left
    if (current || (dash && chosen > 0 && chosen <= c.duration)) {
      if (!current && chosen === 1) air[0] = pos
      const landing = dashStep(air, current ? self.dash!.dir : toward, tick + t,
        current ? t === self.dash!.left : chosen === c.duration, mapId)
      if (landing.how === 'fall') break
      pos = landing.pos
      vel = zero()
    } else {
      vel = walkVelocity(vel, chosen <= 0 ? move : dash ? undefined : toward, brake)
      const points = slide(pos, scale(vel, 1 / gameInfo.hz), mapId)
      if (m.checkSegments) {
        // 每段滑牆或直行均可能在相鄰終點間短暫穿坑，與送出前的煞停檢查用相同判斷。
        for (const q of points) {
          if (crossesVoid(pos, q, bounds(tick + t, mapId), mapId)) return path
          pos = q
        }
      } else {
        pos = points.at(-1)!
        if (!ground(pos, bounds(tick + t, mapId), mapId)) break
      }
    }
    path.push(pos)
  }
  return path
}

// 只對已在公開快照看見的攻擊給致命懲罰。預測的近戰機會另按武器、收招時間及角度加權。
function risk(m: Motion, path: Vec[]) {
  const { threats, level, world, dodge } = m
  let score = 0
  for (const { foe, path: enemy, rays, armedAt } of threats) {
    let closest = Infinity, damage = false
    for (let t = level.delay + 1; t < path.length; t++) {
      const q = path[t]!, old = path[t - 1]!, p = enemy[t]!
      const ray = rays[t]
      if (ray && dodge) {
        const relative = sub(ray.delta, sub(q, old))
        if (sweep(ray.from, relative, old, (world.trial?.radius ?? radii.A) + 0.065) < ray.until) {
          score += 20 + level.horizon - t
          damage = true
          break
        }
      }
      const { stance } = foe
      if (stance?.kind === 'slash' && t <= stance.left && dist(q, p) <= c.slash + 0.045) {
        const delta = sub(q, p)
        if (dot(stance.dir, delta) >= Math.cos(c.arc) * length(delta) &&
          wall(p, delta, 0, world.mapId).time === Infinity) {
          score += (20 + level.horizon - t) * level.punish
          damage = true
          break
        }
      }
      if (armedAt < t && foe.recovery <= t) closest = Math.min(closest, dist(q, p))
    }
    if (!damage) {
      const other = m.target.foe.id !== foe.id
      const margin = other ? 2.45 : m.distance
      score += Math.max(0, margin - closest) * level.bait * (other ? 2.6 : 1.7)
    }
  }
  return score
}

function cost(m: Motion, dir: Vec, path: Vec[]) {
  if (path.length <= m.level.horizon) return Infinity
  const { world, goal, target, level, self } = m
  const end = path.at(-1)!, limit = bounds(world.tick + 84, world.mapId)
  const clearance = edgeDistance(end,limit)
  const axis = unit(sub(target.foe.pos, self.pos))
  const bend = axis.x * dir.y - axis.y * dir.x
  const orbit = m.distance > 1.5 ? 0.38 : 0.035
  const motion = -bend * m.side * orbit - dot(dir, m.move) * 0.06
  const seek = Math.abs(dist(goal, end) - m.distance)
  const center = Math.max(0, 0.65 - clearance) * 2.6
  let threat = risk(m, path)
  // 回程從自己目前的一側切向對手，爭取在接鏢之前命中。
  const b = self.blade
  if ((b.phase === 'back' && !b.harmless) || b.phase === 'hover') {
    const delta = sub(end, b.pos)
    if (sweep(b.pos, delta, target.path[level.horizon]!, world.trial?.radius ?? radii.A) <
      Math.min(1, wall(b.pos, delta, c.blade, world.mapId).time)) threat -= level.punish * 0.8
  }
  return seek + motion + center + threat
}

export function chooseWalk(m: Motion, approachGate = false) {
  let move = zero(), best = Infinity, path: Vec[] = []
  const axis = sub(m.goal, m.self.pos)
  const origin = Math.atan2(axis.y, axis.x)
  for (let i = 0; i <= m.level.directions; i++) {
    const angle = origin + i * Math.PI * 2 / m.level.directions
    // 直行選項若會衝過起跳點，就只走到該點，避免前瞻期較長的檔位沿岸停在射程外。
    const pace = i === 0 && approachGate ?
      Math.min(m.level.pace, length(axis) * gameInfo.hz / (c.run * (m.level.horizon - m.level.delay))) : m.level.pace
    const dir = i === m.level.directions ? zero() : {
      x: pace * Math.cos(angle), y: pace * Math.sin(angle),
    }
    const trial = pathFor(m, dir)
    const score = cost(m, dir, trial)
    if (score < best) { move = dir; best = score; path = trial }
  }
  return { move, path, best }
}

export function chooseDash(m: Motion, aim: Vec, escape: boolean) {
  let answer: Vec | undefined, best = Infinity
  const origin = Math.atan2(aim.y, aim.x)
  const choices = escape ? [-3, 3, -4, 4, 5, -5, 6, 0] : [0, -0.6, 0.6]
  for (const turn of choices) {
    const angle = origin + turn * Math.PI / 6
    const dir = { x: Math.cos(angle), y: Math.sin(angle) }
    const path = pathFor(m, dir, true)
    const q = path.at(-1)!
    if (path.length <= m.level.horizon || dist(q, m.self.pos) < 1) continue
    if (!escape && dist(q, m.target.path[m.level.horizon]!) > c.slash) continue
    const score = cost(m, dir, path)
    if (score < best && score < 15) { best = score; answer = dir }
  }
  return answer
}

// 與一般衝刺共用延遲、危險評分和實際落點。未能抵達下一塊地時繼續步行或等待。
export function crossingDash(m: Motion, start: Vec, destination: Vec) {
  // 瞄準預計送出該刻的位置。起步太早雖可能吃到岸距容錯，卻會正好卡在岸邊。
  const dir = unit(sub(destination,start))
  if (skyRegion(add(start,dir,c.dash)) !== skyRegion(destination)) return
  const path = pathFor(m,dir,true)
  if (path.length > m.level.horizon && skyRegion(path.at(-1)!) === skyRegion(destination) &&
      cost(m,dir,path) < 15) return dir
}
