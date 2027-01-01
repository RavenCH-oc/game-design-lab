import { hoverTicks, rules } from '../core/series.ts'
import { gameInfo, settings as c } from '../core/config.ts'
import { radii } from '../core/contact.ts'
import { flight } from '../core/combat.ts'
import { add, bounds, crossesVoid, dashStep, dist, dot, ground, scale, slide, sub, sweep, unit, wall } from '../core/geometry.ts'
import type { FieldId } from '../core/maps.ts'
import type { Fighter, Snapshot, Vec } from '../core/types.ts'

export type Ray = { from: Vec, delta: Vec, until: number }
export type Threat = { foe: Fighter, path: Vec[], rays: (Ray | undefined)[], armedAt: number }

// 僅延長已看見的速度與招式。對手之後轉向、換招、互推、被擊或其他人接觸鏢都可能讓假設失效。
export function forecast(foe: Fighter, horizon: number, world: Snapshot): Threat {
  const { mapId, tick } = world
  const path = [foe.pos], dash = [foe.pos]
  const { stance } = foe
  const rays: (Ray | undefined)[] = []
  const b = { ...foe.blade }
  let armedAt = b.phase === 'held' && stance?.kind !== 'throw' ? 0 : Infinity
  if (stance?.kind === 'recall') armedAt = stance.left
  for (let i = 1; i <= horizon; i++) {
    const old = path[i - 1]!
    if (foe.dash && i <= foe.dash.left) {
      path.push(dashStep(dash, foe.dash.dir, tick + i, i === foe.dash.left, mapId).pos)
    } else {
      const q = slide(old, scale(foe.vel, 1 / gameInfo.hz), mapId).at(-1)!
      path.push(ground(q, bounds(tick + i, mapId), mapId) ? q : old)
    }
    const q = path[i]!
    if (b.phase === 'held') {
      if (stance?.kind === 'throw' && i === stance.left) {
        b.phase = 'out'
        b.pos = q
        b.dir = stance.dir
        b.age = 0
      }
    } else if (b.phase === 'down') {
      if (dist(q, b.pos) <= c.groundPickup && wall(q, sub(b.pos, q), 0, mapId).time === Infinity) {
        armedAt = Math.min(armedAt, i)
        b.phase = 'held'
      }
    } else if (b.phase === 'hover') {
      if (++b.age === hoverTicks(b)) { b.phase = 'back'; b.age = 0 }
    } else {
      const delta = flight(b, q, world.series)
      const rock = wall(b.pos, delta, c.blade, mapId).time
      const caught = b.phase === 'back' ?
        sweep(b.pos, sub(delta, sub(q, old)), old, c.radius + c.blade) : Infinity
      const until = Math.min(rock, caught)
      // 無傷鏢不觸發閃避或格擋，但須繼續推進才能估算主人何時重新持鏢。
      if (!b.harmless) rays[i] = { from: b.pos, delta, until }
      b.pos = add(b.pos, delta, Math.min(1, until))
      if (until !== Infinity) {
        if (until === rock) b.phase = 'down'
        else { b.phase = 'held'; armedAt = i }
      } else if (++b.age === rules(world.series).outgoing && b.phase === 'out') {
        b.phase = 'hover'
        b.age = 0
      }
    }
  }
  return { foe, path, rays, armedAt }
}

// 預計會先穿過身體的來鏢才值得提前揮刀，避免對手從身後掠過或已撞牆還白等冷卻。
export function intercept(threats: Threat[], path: Vec[], delay: number, mapId?: FieldId, radius: number = radii.A) {
  let urgent = Infinity, aim: Vec | undefined
  for (const { rays } of threats) {
    let direction: Vec | undefined
    for (let i = delay + 1; i < Math.min(urgent, path.length); i++) {
      const ray = rays[i]
      if (!ray) continue
      const old = path[i - 1]!, step = sub(path[i]!, old), relative = sub(ray.delta, step)
      if (i <= delay + c.slashTicks && !direction) {
        const t = sweep(ray.from, relative, old, c.block)
        if (t < ray.until) {
          const offset = add(sub(ray.from, old), relative, t)
          if (dot(offset, relative) < 0 && wall(add(old, step, t), offset, 0, mapId).time === Infinity) {
            direction = unit(offset)
          }
        }
      }
      if (sweep(ray.from, relative, old, radius + 0.07) < ray.until) {
        urgent = i
        aim = direction
        break
      }
    }
  }
  return { urgent, aim }
}

export function kickOut(from: Vec, target: Vec, tick: number, mapId?: FieldId) {
  let start = target
  for (const end of slide(target, scale(unit(sub(target, from)), c.force), mapId)) {
    if (crossesVoid(start, end, bounds(tick, mapId), mapId)) return true
    start = end
  }
  return false
}
