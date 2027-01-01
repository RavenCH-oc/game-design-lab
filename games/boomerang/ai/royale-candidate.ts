import { settings as c } from '../core/config.ts'
import { player } from '../core/engine.ts'
import { add, dist, dot, scale, sub, unit, wall } from '../core/geometry.ts'
import type { Bot, Vec } from '../core/types.ts'
import { stoppable } from './motion.ts'
import { profiles, type Difficulty } from './profiles.ts'
import { byBearing, firstObservation, tacticalBot } from './tactics.ts'

// 僅在單機四人試驗中選用。沿用凍結的普通開場、觀察間隔、反應延遲及共用移動上限。
const opening = { lane:2.4, flank:4.15, space:4.8, retreat:1.2, offset:0.45, corner:0.24 } as const
const navigation = { segment:true, corner:true } as const

function across(pos: Vec, axis: Vec) {
  const normal = { x:-axis.y, y:axis.x }
  return dot(normal,pos) > 0 ? scale(normal,-1) : normal
}

export function createRoyaleCandidate(seed: number, mode: Difficulty): Bot {
  const level = profiles[mode]
  const base = tacticalBot(seed,mode,level,navigation)
  if (mode !== 'normal') return base
  let next = firstObservation(seed,level)
  const stop = next + 2*(c.windup+c.outgoing+c.hover)
  let done = false, inLane = true, flanking = false, reached = false
  let start: Vec | undefined, axis: Vec | undefined, tangent: Vec | undefined
  let pending: { tick:number, move?:Vec } | undefined, steering: Vec | undefined
  return sight=>{
    const input = base(sight)
    const { world, self } = sight
    if (done || world.players.length !== 4 || world.result) return input
    const p = player(world,self), { tick } = world
    if (input.action || tick >= stop || p.dead || p.stance || p.dash || p.blade.phase !== 'held') {
      done = true
      return input
    }
    if (tick >= next) {
      next = tick + level.interval
      const foe = world.players.filter(q=>q.id !== self && !q.dead)
        .sort((a,b)=>dist(a.pos,p.pos)-dist(b.pos,p.pos) || byBearing(p,a,b))[0]
      if (!foe) return input
      const delta = sub(foe.pos,p.pos), dir = unit(delta)
      start ??= p.pos
      axis ??= dir
      tangent ??= across(p.pos,dir)
      const progress = dot(sub(p.pos,start),tangent)
      if (progress >= opening.lane) inLane = false
      const near = dist(foe.pos,p.pos)
      const charge = near < c.range && dot(dir,foe.vel) < -1
      const blocked = wall(p.pos,delta,0,world.mapId).time < 1
      if (charge && progress < opening.lane) flanking = true
      if (progress >= opening.flank) reached = true
      let move = inLane ? tangent : undefined
      if (flanking && !reached) move = unit(add(tangent,axis,-opening.corner))
      else if (!flanking && (charge || near < opening.space) && !blocked) {
        move = unit(add(across(p.pos,dir),dir,charge ? -opening.retreat : -opening.offset))
      }
      pending = { tick:tick+level.delay, move:move && scale(move,level.pace) }
    }
    if (pending && pending.tick <= tick) {
      steering = pending.move
      pending = undefined
    }
    // 不把改動寫回底層策略。出招、瞄準、煞車安全檢查都留在原路徑。
    return steering && stoppable(p,steering,world) ? { ...input, move:steering } : input
  }
}
