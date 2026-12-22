import { settings as c, defaultBrake, gameInfo, island2Version, isBrake, legacyVersion, limit, type Brake, type Start } from './config.ts'
import { bounds, crossesVoid, dashStep, dist, ground, inside, length, scale, slide, sub, unit, zero } from './geometry.ts'
import { finish, hold, interrupt, normalizeFrame, prepare } from './actions.ts'
import { fly, strikes } from './combat.ts'
import { canPickUp, recoveryPath } from './recovery.ts'
import type { Cause, Death, Event, FallKind, Fighter, Frame, Replay, Seat, Snapshot, State, Vec, View } from './types.ts'

export function createState(seed: number, start: Start = 'duel', brake: Brake = defaultBrake): State {
  if (!isBrake(brake)) throw Error('煞車設定無效')
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff || !Object.hasOwn(c.starts, start)) {
    throw Error('種子或起點無效')
  }
  const spawn = c.starts[start]
  function fighter(id: Seat, sign: number): Fighter {
    const pos = { x: sign * spawn.x, y: spawn.y }, face = { x: -sign, y: 0 }
    return { id, team: id === 'A' ? 1 : 2, pos, face, vel: zero(), dash: null, stance: null,
      cooldown: 0, recovery: 0, blade: { phase: 'held', pos, dir: face, age: 0 } }
  }
  return { seed, start, version: gameInfo.version, brake, players: [fighter('A', -1), fighter('B', 1)], tick: 0, result: null,
    pending: {}, paths: { A: [], B: [] } }
}

export function snapshot({ tick, brake, players, result }: Snapshot): Snapshot {
  return structuredClone({ tick, brake, players, result })
}
export function view(s: Snapshot, self: Seat): View {
  return { self, world: snapshot(s) }
}
export const result = (s: Snapshot) => s.result
export function player(s: Snapshot, id: Seat) {
  return s.players[0].id === id ? s.players[0] : s.players[1]
}
export const other = (id: Seat) => id === 'A' ? 'B' : 'A'

function walk(p: Fighter, d: Vec, b: Vec) {
  let fell = false
  for (const end of slide(p.pos, d)) {
    if (crossesVoid(p.pos, end, b)) fell = true
    p.pos = end
  }
  return fell
}

function separate(a: Fighter, b: Fighter, size: Vec, s: State, events: Event[], pushedOff: (id: Seat) => void) {
  const push = (p: Fighter, delta: Vec) => {
    const from = p.pos
    const onLand = ground(p.pos, size)
    const fell = walk(p, delta, size)
    if (dist(from, p.pos) > 1e-9) interrupt(s, p, events, 'body')
    if (fell && (!p.dash || onLand)) pushedOff(p.id)
    if (p.dash) s.paths[p.id] = [p.pos]
  }
  // 每次平分剩餘穿入量。靠牆一方推不動時另一方繼續移開。
  for (let i = 0; i < 24; i++) {
    const off = sub(b.pos, a.pos), n = length(off)
    const overlap = 2 * c.radius - n
    if (overlap <= 1e-8) break
    const dir = n > 1e-9 ? unit(off) : { x: 1, y: 0 }
    push(a, scale(dir, -overlap / 2))
    push(b, scale(dir, overlap / 2))
  }
}

export function step(previous: State, input?: unknown): { state: State, events: Event[], frame: Frame } {
  const s = structuredClone(previous), events: Event[] = []
  const frame = normalizeFrame(input)
  if (s.result) return { state: s, events, frame }
  const tick = ++s.tick, size = bounds(tick)
  const a = player(s, 'A'), b = player(s, 'B'), both = [a, b]
  const before = { A: a.pos, B: b.pos }
  const causes: Partial<Record<Seat, Cause>> = {}
  const kill = (id: Seat, why: Cause) => { causes[id] ??= why }
  const falls = new Map<Seat, FallKind>()
  const shrinking = tick === size.tick
  if (c.stages.some(stage => stage.tick === tick + c.warning)) events.push({ type: 'warning', tick })
  if (shrinking) {
    events.push({ type: 'shrink', tick })
    for (const p of both) if (!inside(p.pos, size)) kill(p.id, 'collapse')
  }
  for (const p of both) {
    if (causes[p.id]) continue
    prepare(s, p, frame[p.id], events)
    if (p.dash) {
      const last = --p.dash.left === 0
      const landing = dashStep(s.paths[p.id], p.dash.dir, tick, last)
      p.pos = landing.pos
      if (last) {
        if (landing.how === 'fall') falls.set(p.id, 'dash')
        events.push({ type: 'land', id: p.id, how: landing.how })
        p.dash = null
        s.paths[p.id] = []
      }
    } else if (walk(p, scale(p.vel, 1 / gameInfo.hz), size)) falls.set(p.id, 'walk')
  }

  const active = both.filter(p => causes[p.id] !== 'collapse')
  for (const p of active) {
    const enemy = player(s, other(p.id))
    const cause = fly(p, enemy, before[p.id], before[enemy.id], events)
    if (cause) kill(enemy.id, cause)
  }
  const kicks: { attacker: Fighter, target: Fighter, dir: Vec }[] = []
  for (const p of active) {
    const enemy = player(s, other(p.id))
    if (strikes(p, enemy, 'slash')) kill(enemy.id, 'slash')
    if (strikes(p, enemy, 'kick')) kicks.push({ attacker: p, target: enemy, dir: unit(sub(enemy.pos, p.pos)) })
  }
  for (const { attacker, target, dir } of kicks) {
    attacker.stance = null
    interrupt(s, target, events, 'kick')
    target.dash = null
    target.vel = zero()
    s.paths[target.id] = []
    events.push({ type: 'push', id: attacker.id })
    if (walk(target, scale(dir, c.force), size)) kill(target.id, 'kick')
  }
  if (active.length === 2) separate(a, b, size, s, events, id => {
    if (!falls.has(id)) falls.set(id, 'body')
  })
  for (const p of active) {
    if (falls.has(p.id)) kill(p.id, 'fall')
    if (p.blade.phase === 'down') {
      const old = s.version === legacyVersion
      const check = !old && (shrinking || player(previous, p.id).blade.phase !== 'down')
      const path = check ? recoveryPath(p.blade.pos, size) : null
      if (path) {
        // 彈回當刻不直接交給主人，後續仍要依正常拾取或召回規則。
        p.blade.pos = { ...path.at(-1)! }
        events.push({ type: 'shore', id: p.id, path })
      } else if (canPickUp(p.pos, p.blade.pos, s.version)) {
        interrupt(s, p, events, 'pickup')
        hold(p)
        events.push({ type: 'pickup', id: p.id })
      }
    }
    finish(p, events)
  }

  const deaths: Death[] = []
  for (const { id } of both) {
    const cause = causes[id]
    if (cause) {
      deaths.push({ id, cause })
      const fallKind = cause === 'fall' && s.version !== legacyVersion ? falls.get(id) : undefined
      events.push(fallKind ? { type: 'death', id, cause, fallKind } : { type: 'death', id, cause })
    }
  }
  if (deaths.length || tick === limit) {
    const single = deaths.length === 1 ? deaths[0] : null
    s.result = { winner: single ? other(single.id) : null,
      reason: single?.cause ?? (deaths.length ? 'double' : 'time'), deaths }
    events.push({ type: 'end', result: s.result })
  }
  return { state: s, events, frame }
}

export function recordReplay(state: State, frames: Frame[]): Replay {
  if (frames.length !== state.tick) throw Error('操作數與刻數不符')
  const { version, brake, seed, start } = state
  return version === legacyVersion ? { version, seed, start, frames } : { version, brake, seed, start, frames }
}

export function replay(record: Replay) {
  const { version, brake, frames } = record
  const valid = version === legacyVersion ? !Object.hasOwn(record, 'brake') :
    (version === gameInfo.version || version === island2Version) && isBrake(brake)
  if (!valid || !Array.isArray(frames) || frames.length > limit || !Object.hasOwn(c.starts, record.start)) {
    throw Error('回放版本、煞車、起點或長度錯誤')
  }
  let s = createState(record.seed, record.start, version === legacyVersion ? 'A48' : brake)
  s.version = version
  const events: Event[][] = []
  for (const frame of record.frames) {
    if (s.result) throw Error('終局後有多餘動作')
    const next = step(s, frame)
    s = next.state
    events.push(next.events)
  }
  return { state: s, events }
}
