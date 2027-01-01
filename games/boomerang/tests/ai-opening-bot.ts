// 獨立四人試驗。外層只調整首次交手前的移動建議，不改任何指令或實際規則。
import { stoppable } from '../ai/motion.ts'
import { profiles } from '../ai/profiles.ts'
import { byBearing, firstObservation } from '../ai/tactics.ts'
import { createBot, type Mode } from '../bot.ts'
import { settings as c } from '../core/config.ts'
import { player } from '../core/engine.ts'
import { add, dist, dot, scale, sub, unit, wall } from '../core/geometry.ts'
import type { Bot, Fighter, Snapshot, Vec } from '../core/types.ts'

export type Low = 'easy' | 'normal'
export const variants = {
  base: { lane: 0, space: 0 },
  lane: { lane: 2.4, space: 0 },
  space: { lane: 0, space: 4.8 },
  both: { lane: 2.4, space: 4.8 },
  cross: { lane: 4.15, space: 0 },
  bank: { lane: 4.15, space: 0, slope: 0.24 },
  fanEasy: { lane: 0, space: 4.8, retreat: 1.2 },
  fanNormal: { lane: 2.4, space: 4.8, retreat: 1.2 },
  coverEasy: { lane: 0, space: 4.8, retreat: 1.2, cover: true },
  coverNormal: { lane: 2.4, space: 4.8, retreat: 1.2, cover: true },
  curveEasy: { lane: 0, space: 4.8, corner: 0.24 },
  curveNormal: { lane: 2.4, space: 4.8, retreat: 1.2, corner: 0.24 },
  hookEasy: { lane: 0, space: 4.8, corner: 0.9 },
  hookNormal: { lane: 2.4, space: 4.8, retreat: 1.2, corner: 0.9 },
  spreadEasy: { lane: 0, space: 4.8, corner: 0.9, spread: 0.7 },
  spreadNormal: { lane: 2.4, space: 4.8, retreat: 1.2, corner: 0.9, spread: 0.7 },
} as const
export type Variant = keyof typeof variants

function closest(self: Fighter, world: Snapshot) {
  return world.players.filter(p => p.id !== self.id && !p.dead)
    .sort((a, b) => dist(a.pos, self.pos) - dist(b.pos, self.pos) || byBearing(self, a, b))[0]
}

function across(pos: Vec, axis: Vec) {
  const normal = { x: -axis.y, y: axis.x }
  return dot(normal, pos) > 0 ? scale(normal, -1) : normal
}

export function candidate(seed: number, mode: Mode, variant: Variant, base = createBot(seed, mode)): Bot {
  if (variant === 'base' || (mode !== 'easy' && mode !== 'normal')) return base
  const config = variants[variant], { space } = config, level = profiles[mode]
  const slope = 'slope' in config ? config.slope : 0
  const retreat = 'retreat' in config ? config.retreat : 0
  const corner = 'corner' in config ? config.corner : 0
  const spread = 'spread' in config ? ((seed >>> 24) / 255 * 2 - 1) * config.spread : 0
  const lane = config.lane && config.lane + spread
  let next = firstObservation(seed, level)
  const stop = next + 2 * (c.windup + c.outgoing + c.hover)
  let done = false, inLane = lane > 0, flanking = false, charged = false, reached = false
  let start: Vec | undefined, axis: Vec | undefined, tangent: Vec | undefined, heading: Vec | undefined
  let pending: { tick: number, move?: Vec } | undefined, steering: Vec | undefined
  return sight => {
    const input = base(sight)
    const { world, self: id } = sight
    if (done || world.players.length !== 4 || world.result) return input
    const actor = player(world, id), { tick } = world
    if (input.action || tick >= stop || actor.dead || actor.stance || actor.dash || actor.blade.phase !== 'held') {
      done = true
      return input
    }
    if (tick >= next) {
      next = tick + level.interval
      const foe = closest(actor, world)
      if (!foe) return input
      const dir = unit(sub(foe.pos, actor.pos))
      start ??= actor.pos
      axis ??= dir
      tangent ??= across(actor.pos, dir)
      heading ??= slope ? unit(add(tangent, dir, -slope)) : tangent
      const offset = sub(actor.pos, start), progress = dot(offset, tangent)
      if (progress >= lane) inLane = false
      let route = inLane ? heading : undefined
      const delta = sub(foe.pos, actor.pos)
      const near = dist(foe.pos, actor.pos)
      const charge = near < c.range && dot(dir, foe.vel) < -1
      const blocked = wall(actor.pos, delta, 0, world.mapId).time < 1
      if (charge) {
        charged = true
        if (corner && progress < 2.4) flanking = true
      }
      if (progress >= 4.15 + spread) reached = true
      if (flanking && !reached) {
        const deep = corner === 0.9 && dot(offset, axis) <= -1.1
        route = deep ? tangent : unit(add(tangent, axis, -corner))
      } else if ('cover' in config && charged && blocked && !reached) {
        route = tangent
      } else if (!flanking && space && (retreat && charge || near < space) && !blocked) {
        route = unit(add(across(actor.pos, dir), dir, retreat && charge ? -retreat : -0.45))
      }
      pending = { tick: tick + level.delay, move: route && scale(route, level.pace) }
    }
    if (pending && pending.tick <= tick) {
      steering = pending.move
      pending = undefined
    }
    return steering && stoppable(actor, steering, world) ? { ...input, move: steering } : input
  }
}
