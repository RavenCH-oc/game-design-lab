import { canStart } from '../core/actions.ts'
import { gameInfo, settings as c } from '../core/config.ts'
import { player } from '../core/engine.ts'
import { add, bounds, dist, dot, launchPreview, length, preview, scale, sub, unit, wall, zero } from '../core/geometry.ts'
import { canPickUp, nearestStand } from '../core/recovery.ts'
import { getMap } from '../core/maps.ts'
import type { Bot, Command, Fighter, Seat, Snapshot, Vec } from '../core/types.ts'
import { forecast, intercept, kickOut, type Threat } from './forecast.ts'
import { chooseDash, chooseWalk, crossingDash, pathFor, stoppable, type Motion } from './motion.ts'
import { profiles, type Difficulty, type Profile } from './profiles.ts'
import { makeRoute } from './routes.ts'
import { skyGate } from './sky-route.ts'

export type { Difficulty }

type Plan = { move: Vec, aim: Vec, action?: Command }
type Rolls = { parry: number, dash: number, shot: number, error: number }

// 同分時先選更接近面前的對手，再依相對方位。換席或更換陣列排列不改變目標。
export function byBearing(self: Fighter, a: Fighter, b: Fighter) {
  const d = sub(b.pos, a.pos)
  return dot(self.face, d) || self.face.x * d.y - self.face.y * d.x
}

function targetCost(self: Fighter, enemy: Fighter, world: Snapshot, focus?: Seat) {
  const offset = sub(enemy.pos, self.pos)
  const cover = wall(self.pos, offset, c.blade, world.mapId).time < 1
  const open = enemy.blade.phase !== 'held' || enemy.recovery > c.duration || enemy.stance?.kind === 'throw'
  return length(offset) + (cover ? 1.8 : 0) - (focus === enemy.id ? 0.6 : 0)
    - (open ? 0.85 : 0) - (enemy.stance?.kind === 'recall' ? 0.55 : 0)
}

// 持鏢者等對方揮空、出手或失鏢時近身。空手時留意可以踢落的角度，否則先取回武器。
function objective(self: Fighter, target: Threat, world: Snapshot, level: Profile) {
  const { mapId, tick } = world
  const { foe, armedAt } = target
  const blade = self.blade, pos = self.pos
  const armed = blade.phase === 'held'
  const opening = armedAt > level.horizon || foe.recovery > level.delay + c.slashTicks
  if (blade.phase === 'down') {
    // 撞柱後的落鏢可能落在角色半徑無法抵達的圓環。改找站得住且能拾取的點。
    const stand = nearestStand(blade.pos, bounds(tick, mapId), mapId)
    if (canPickUp(stand, blade.pos, gameInfo.version, mapId)) {
      return { goal: stand, distance: 0, retrieve: dist(pos, stand) < 3.35 }
    }
    return { goal: foe.pos, distance: 4.5, retrieve: false }
  }
  const goal = target.path[level.delay + 4]!
  if (armed && foe.blade.phase === 'down' && !foe.stance && dist(foe.pos, foe.blade.pos) < 3.8) {
    // 堵在對手和他的落鏢之間，保留射線與近戰距離。
    return { goal: add(goal, sub(foe.blade.pos, goal), 0.26 * level.punish), distance: 0.47, retrieve: false }
  }
  if (!armed && kickOut(pos, goal, tick, mapId)) return { goal, distance: 0.9, retrieve: false }
  // 持鏢者還能突進時留橫移空間。對方已交刀則等有效幀結束再逼近。
  if (level.spacing && armed && armedAt===0) {
    if (foe.stance?.kind==='slash') return { goal, distance:2.15, retrieve:false }
    if (foe.recovery > level.delay + 4) return { goal, distance:0.78, retrieve:false }
    return { goal, distance:foe.cooldown<=level.interval ? 3.15 : 2.05, retrieve:false }
  }
  const distance = opening ? 0.78 : 1.05 + (armed ? 1.18 : 2.55) * level.bait
  return { goal, distance, retrieve: false }
}

function melee(m: Motion, path: Vec[]): Command | undefined {
  const { world, self, threats, level } = m
  const kind = self.blade.phase === 'held' ? 'slash' : 'kick'
  if (!canStart(self, kind)) return
  const window = level.delay + (kind === 'slash' ? c.slashTicks : c.kickTicks)
  let earliest = Infinity, aim: Vec | undefined
  for (const threat of threats) for (let t = level.delay + 1; t <= window; t++) {
    const pos = path[t] ?? self.pos, foe = threat.path[t]!
    const delta = sub(foe, pos)
    if (length(delta) > c[kind] + 0.12 * (1 - level.punish)) continue
    if (wall(pos, delta, 0, world.mapId).time < 1) continue
    const rank = t - (kind === 'kick' && kickOut(pos, foe, world.tick + t, world.mapId) ? 8 : 0)
    if (rank < earliest) { aim = unit(delta); earliest = rank }
    break
  }
  if (aim) return { kind, dir: aim }
}

function shot(m: Motion, move: Vec, aimError: number) {
  const { self, target: { foe }, world, level } = m
  const { pos, fall } = launchPreview(self, move, world.tick, world.brake, world.mapId)
  if (fall) return
  const delta = sub(foe.pos, pos)
  const leadTime = (c.windup + level.delay) / gameInfo.hz + length(delta) / 11
  const offset = add(delta, foe.vel, leadTime * level.lead)
  const dir = unit(add(offset, { x: -offset.y, y: offset.x }, aimError))
  if (wall(pos, scale(dir, length(offset)), c.blade, world.mapId).time <= 1) return
  return dir
}

function decide(m: Motion, retrieve: boolean, rolls: Rolls, crossing?: Vec): Plan {
  const { level, self, target, threats, world } = m
  const { foe } = target
  const near = dist(foe.pos, self.pos)
  const natural = pathFor(m, m.move)
  const alert = intercept(threats, natural, level.delay, world.mapId, world.trial?.radius)
  const aim = unit(sub(foe.pos, self.pos))
  const { move, path, best } = chooseWalk(m, !!crossing)
  // 刀不擋刀。已看到衝刺才側閃，對手出刀後不往尚有效的扇區內衝。
  const readyBlade = foe.blade.phase==='held' && foe.stance?.kind!=='throw'
  const liveSlash = foe.stance?.kind==='slash'
  if (level.spacing && readyBlade && canStart(self,'dash') && (foe.dash || liveSlash)) {
    const closing = target.path.slice(1, c.duration+1).some(q=>dist(self.pos,q)<c.slash+0.6)
    if (closing) {
      const dir = chooseDash(m,aim,true)
      if (dir) return { move:zero(), aim, action:{kind:'dash',dir} }
    }
  }
  // 持鏢者一直追到安全距離內，趁側移仍有速度時用直投逼他改道。
  // 若對方已能立刻出刀，投擲前搖來不及，改用衝刺拉出反打角度。
  if (level.spacing && readyBlade && !foe.dash && !liveSlash && foe.recovery<=level.delay &&
      dot(foe.vel,aim)<-2 && alert.urgent===Infinity) {
    if (near>=2.68 && near<=3.45 && canStart(self,'throw')) {
      const dir=shot(m,move,(2*rolls.error-1)*level.aimError)
      if (dir) return { move,aim:dir,action:{kind:'throw',dir} }
    }
    if (near<2.35 && canStart(self,'dash')) {
      const dir=chooseDash(m,aim,true)
      if (dir) return {move:zero(),aim,action:{kind:'dash',dir}}
    }
  }
  const strike = melee(m, path)
  if (strike && (alert.urgent === Infinity || strike.kind === 'slash' &&
    alert.aim && dot(strike.dir, alert.aim) > Math.cos(c.arc))) return { move, aim, action: strike }
  if (alert.aim && canStart(self, 'slash') && rolls.parry < level.parry) {
    return { move: m.move, aim: alert.aim, action: { kind: 'slash', dir: alert.aim } }
  }
  const danger = alert.urgent <= level.delay + level.interval + 5 || best > 15
  const escape = danger || (!strike && target.armedAt === 0 &&
    (self.blade.phase !== 'held' || self.recovery > level.interval + 3) && near < 2.35)
  const punish = (!level.spacing || !liveSlash) && self.blade.phase === 'held' && self.recovery <= c.duration && near > 1.8 &&
    near <= c.dash + 1 && (target.armedAt > level.horizon || foe.recovery >= c.duration)
  if (canStart(self, 'dash') && (escape || punish) && rolls.dash < level.dash) {
    const dir = chooseDash(m, unit(sub(target.path[c.duration]!, self.pos)), escape)
    if (dir) return { move: zero(), aim, action: { kind: 'dash', dir } }
  }
  if (strike) return { move, aim, action: strike }
  if (danger) return { move, aim }
  if (self.blade.phase === 'down' && !retrieve) {
    // 引導愈接近完成，可容忍的接近距離愈短。仍須先閃避預計來鏢、斬擊與近身壓力。
    const progress = self.stance?.kind === 'recall' ? 1 - self.stance.left / c.recall : 0
    const clearance = 4.2 - progress * (4.2 - c.slash - 0.15)
    const safe = threats.every(t => dist(t.foe.pos, self.pos) >= clearance ||
      wall(self.pos, sub(t.foe.pos, self.pos), c.radius, world.mapId).time < 1)
    if (safe) {
      return { move: zero(), aim, action: canStart(self, 'recall') ? { kind: 'recall', dir: aim } : undefined }
    }
  }
  if (canStart(self, 'throw') && near < level.range && near > 1.6 + 1.2 * level.bait &&
    rolls.shot < level.throwChance && !(level.spacing && readyBlade &&
      (foe.dash || (foe.cooldown<=level.delay && near<4.75 && foe.recovery<=c.duration)))) {
    const dir = shot(m, move, (2 * rolls.error - 1) * level.aimError)
    if (dir) return { move, aim: dir, action: { kind: 'throw', dir } }
  }
  const departure = natural[level.delay]
  if (crossing && departure && canStart(self,'dash')) {
    const dir = crossingDash(m,departure,crossing)
    if (dir) return { move:zero(), aim, action:{kind:'dash',dir} }
  }
  return { move, aim }
}

// 先混合位元，連號種子才不會長期選同一個繞柱側。
function mix(seed: number) {
  let rng = Math.imul(seed ^ (seed >>> 16), 0x7feb352d)
  rng = Math.imul(rng ^ (rng >>> 15), 0x846ca68b)
  return (rng ^ (rng >>> 16)) >>> 0
}

export function firstObservation(seed: number, level: Profile) {
  return level.stagger ? mix(seed) % level.interval : 0
}

// 僅供四人混戰尋路試驗。保持 createBot 與兩人既有行為，兩項可分別驗證。
export type Navigation = Readonly<{ segment: boolean, corner: boolean }>
export function tacticalBot(seed: number, mode: Difficulty, tuning: Profile = profiles[mode], navigation?: Navigation): Bot {
  const route = makeRoute(), level = { ...tuning }
  const around = makeRoute(true)
  let rng = mix(seed)
  function random() {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0
    return rng / 4294967296
  }
  let side = random() < 0.5 ? -1 : 1, turnAt = 75 + random() * 75
  const scoutScale = 0.72 + rng / 4294967296 * 0.56
  let scoutUntil: number | undefined
  let focus: Seat | undefined
  let move = zero(), aim = zero()
  let pending: { at: number, next: Plan } | undefined
  let previousGate: ReturnType<typeof skyGate>
  let observe = firstObservation(seed, level), circling = 0
  const patience = level.patience ? level.patience + (mix(seed) >>> 16) % 23 : Infinity
  return ({ self: id, world }) => {
    const self = player(world, id), { tick, mapId } = world
    if (world.result || self.dead) return {}
    if (tick >= observe) {
      const pits = !!navigation && world.players.length === 4 && getMap(mapId).holes.length > 0
      const islands = mapId === 'sky-1'
      const newMap = islands || mapId === 'altar-3'
      const checkSegments = newMap || pits && navigation.segment
      observe = tick + level.interval
      if (tick >= turnAt) { side *= -1; turnAt = tick + 75 + random() * 75 }
      const threats = world.players.filter(q => q.id !== id && !q.dead)
        .sort((a, b) => targetCost(self, a, world, focus) - targetCost(self, b, world, focus) ||
          byBearing(self, a, b)).map(q => forecast(q, level.horizon, world))
      // 困難只精看即將到來的前幾段，保持落地規劃所需的完整移動窗口。
      if (level.flightSight) for (const t of threats) t.rays.length = Math.min(t.rays.length,level.flightSight+1)
      const target = threats[0]
      if (!target) return {}
      focus = target.foe.id
      // 開場先側移觀察。任何一人出招或近身都會結束試探，不靠延遲時鐘讓招。
      const scout = world.players.length === 4 ? level.royaleScout ?? level.scout : level.scout
      scoutUntil ??= Math.round(scout * scoutScale)
      if (threats.some(t => t.foe.stance || t.foe.dash || t.foe.blade.phase !== 'held' ||
        dist(t.foe.pos, self.pos) < 3.4)) scoutUntil = 0
      const dodge = random() < level.dodge
      const rolls = { parry: random(), dash: random(), shot: random(), error: random() }
      if (tick < scoutUntil) {
        const aim = unit(sub(target.foe.pos, self.pos))
        const goal = add(add(self.pos, { x: -aim.y, y: aim.x }, 2 * side), aim, 0.5)
        const patrol = chooseWalk({ world, self, target, threats, level, move, goal, distance: 0, side, dodge: true, checkSegments })
        pending = { at: tick + level.delay, next: { move: patrol.move, aim } }
      } else {
        const intent = objective(self, target, world, level)
        const gate = islands ? skyGate(self,intent.goal,tick,level.pace,side,previousGate) : undefined
        if (!self.dash) previousGate = gate
        const navigate = newMap || (pits && navigation.corner) ? around : route
        const goal = navigate(self.pos, gate?.a ?? intent.goal, move, tick, side, mapId)
        // 兩名持鏢者若都只等揮空，可能永遠只差一步。持續近身沒有出招時改為主動壓近。
        if (level.patience && self.blade.phase === 'held' && target.foe.blade.phase === 'held' &&
          !self.stance && !target.foe.stance && dist(target.foe.pos, self.pos) < 3.25) circling += level.interval
        else circling = 0
        const distance = goal !== intent.goal ? 0 : circling >= patience ? 0.92 : intent.distance
        const motion: Motion = { world, self, target, threats, level, move, goal, distance, side, dodge, checkSegments }
        const next = decide(motion, intent.retrieve, rolls, gate?.b)
        pending = { at: tick + level.delay, next }
      }
    }
    let action: Command | undefined
    if (pending && tick >= pending.at) {
      const plan = pending.next
      move = plan.move
      aim = plan.aim
      const cmd = plan.action
      if (cmd && length(cmd.dir) > 1e-9 && canStart(self, cmd.kind) &&
        (cmd.kind !== 'dash' || preview(self.pos, cmd.dir, tick, mapId).how !== 'fall')) action = cmd
      pending = undefined
    }
    if (self.dash || !stoppable(self, move, world)) move = zero()
    return { move, aim: length(aim) ? aim : self.face, action }
  }
}
