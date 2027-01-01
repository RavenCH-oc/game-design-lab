import { radii } from './core/contact.ts'
import { duelProfiles } from './ai/profiles.ts'
import { settings as c } from './core/config.ts'
import { canStart } from './core/actions.ts'
import { player } from './core/engine.ts'
import { add, bounds, clearance as edgeDistance, crossesVoid, dist, ground, length, preview, scale, sub, sweep, unit, wall, zero } from './core/geometry.ts'
import type { FieldId } from './core/maps.ts'
import type { Bot, Command, Fighter, Vec, View } from './core/types.ts'
import { byBearing, tacticalBot, type Difficulty } from './ai/tactics.ts'
import { stoppable } from './ai/motion.ts'

export type { Difficulty } from './ai/tactics.ts'
export type Mode = 'sparring' | 'still' | 'fixed' | Difficulty
export const baseline = { interval: 10, latency: 5, error: 0.13, dodge: 3.1, throwRange: 6.6, brakeCheck: true }
const directions = Array.from({ length: 24 }, (_, i) => ({
  x: Math.cos(i * Math.PI / 12), y: Math.sin(i * Math.PI / 12),
}))

function danger(p: Fighter, enemy: Fighter, radius: number = radii.A) {
  const b = enemy.blade
  if (b.harmless || (b.phase !== 'out' && b.phase !== 'back')) return false
  return sweep(b.pos, scale(b.dir, baseline.dodge), p.pos, radius + 0.25) !== Infinity
}

// 從可走扇區選短程目標。以固定偏側繞柱，避免在正中央來回換邊。
function steer(p: Fighter, enemy: Fighter, goal: Vec, tick: number, side: number, dodge: boolean, mapId?: FieldId) {
  const b = bounds(tick + 36, mapId)
  let best = zero(), cost = Infinity
  for (const d of directions) {
    const q = add(p.pos, d, 1.4)
    if (crossesVoid(p.pos, q, bounds(tick, mapId), mapId) || wall(p.pos, sub(q, p.pos), c.radius, mapId).time < 1) continue
    const blocked = wall(q, sub(goal, q), c.blade, mapId).time < 1
    const margin = edgeDistance(q,b)
    let score = dist(q, goal) + (blocked ? 1.6 : 0) + Math.max(0, 0.48 - margin) * 4
    if (blocked) score += d.y * side * 0.65
    if (dodge) {
      const v = enemy.blade.dir, offset = sub(q, enemy.blade.pos)
      score -= Math.abs(v.x * offset.y - v.y * offset.x) * 4
    }
    if (score < cost) { best = d; cost = score }
  }
  return best
}

export function createBot(seed = 0, mode: Mode = 'sparring', brakeCheck = baseline.brakeCheck): Bot {
  if (mode !== 'sparring' && mode !== 'still' && mode !== 'fixed') {
    const original = tacticalBot(seed,mode)
    if (mode !== 'hard' && mode !== 'master') return original
    let candidate: Bot | undefined
    return sight => {
      if (sight.world.players.length !== 2 || sight.world.trial?.tactics !== 'commit') return original(sight)
      candidate ??= tacticalBot(seed,mode,duelProfiles[mode])
      return candidate(sight)
    }
  }
  let rng = seed >>> 0
  function random() {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0
    return rng / 4294967296
  }
  const side = random() < 0.5 ? -1 : 1
  let move = zero(), aim = zero()
  let plan: { at: number, move: Vec, aim: Vec, action?: Command } | undefined
  return ({ self, world }: View) => {
    if (world.result || mode === 'still') return {}
    const p = player(world, self)
    if (p.dead) return {}
    const { tick, mapId } = world
    if (mode === 'fixed') {
      const dir = { x: self === 'A' || self === 'C' ? 1 : -1, y: 0 }
      if (canStart(p, 'recall')) return { action: { kind: 'recall', dir } }
      if (tick % 120 === 30 && canStart(p, 'throw')) return { action: { kind: 'throw', dir } }
      return { aim: dir }
    }
    if (tick % baseline.interval === 0) {
      const enemy = world.players.filter(q => q.id !== self && !q.dead)
        .sort((a, b) => dist(p.pos, a.pos) - dist(p.pos, b.pos) || byBearing(p, a, b))[0]
      if (!enemy) return {}
      const vec = sub(enemy.pos, p.pos), distance = length(vec)
      const toward = unit(vec)
      const error = (2 * random() - 1) * baseline.error
      const lead = add(vec, enemy.vel, Math.min(0.27, distance / 17))
      const dir = unit(add(lead, { x: -lead.y, y: lead.x }, error))
      const dodge = danger(p, enemy,world.trial?.radius), down = p.blade.phase === 'down'
      const retrieving = down && ground(p.blade.pos, bounds(tick, mapId), mapId) && dist(p.pos, p.blade.pos) < 3
        && wall(p.pos, sub(p.blade.pos, p.pos), c.radius, mapId).time === Infinity
        && !crossesVoid(p.pos, p.blade.pos, bounds(tick, mapId), mapId)
      const goal = retrieving ? p.blade.pos : enemy.pos
      let next = steer(p, enemy, goal, tick, side, dodge, mapId)
      let action: Command | undefined
      if (dodge && canStart(p, 'slash') && dist(enemy.blade.pos, p.pos) < 2.5) {
        action = { kind: 'slash', dir: unit(sub(enemy.blade.pos, p.pos)) }
      } else if (distance < 1.56 && canStart(p, 'slash')) action = { kind: 'slash', dir: toward }
      else if (distance < 1.45 && canStart(p, 'kick')) action = { kind: 'kick', dir: toward }
      else if (dodge && canStart(p, 'dash') && length(next)) action = { kind: 'dash', dir: next }
      else if (down && !retrieving && canStart(p, 'recall')) action = { kind: 'recall', dir: toward }
      else if (canStart(p, 'throw') && distance < baseline.throwRange &&
        wall(p.pos, scale(dir, distance), c.blade, mapId).time === Infinity && random() > 0.24) {
        action = { kind: 'throw', dir }
      }
      if (!dodge && (action?.kind === 'recall' || p.stance?.kind === 'recall')) next = zero()
      plan = { at: tick + baseline.latency, move: next, aim: dir, action }
    }
    let action: Command | undefined
    if (plan?.at === tick) {
      move = plan.move
      aim = plan.aim
      const cmd = plan.action
      if (cmd && canStart(p, cmd.kind) && (cmd.kind !== 'dash' ||
          preview(p.pos, cmd.dir, tick, mapId).how === 'safe')) action = cmd
      plan = undefined
    }
    if (crossesVoid(p.pos, add(p.pos, move, 0.45), bounds(tick, mapId), mapId)) move = zero()
    if (brakeCheck && !p.dash && !stoppable(p, move, world)) move = zero()
    if (action?.kind === 'dash') move = zero()
    // 新版場地：閃避與召回同刻時只留閃避。無地圖欄位的舊研究保留既有請求與拒絕事件。
    if (mapId && action?.kind === 'recall' && length(move)) action = undefined
    return { move, aim: length(aim) ? aim : p.face, action }
  }
}
