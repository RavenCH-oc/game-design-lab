import { canTurn } from './series.ts'
import { buffer, legacyVersion, settings as c } from './config.ts'
import { inputDirection, length, walkVelocity, zero } from './geometry.ts'
import type { Command, Event, Fighter, Frame, LocalInput, Move, RecallReject, RecallStop, State, Vec } from './types.ts'

function record(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}
function vector(v: unknown, direction: boolean) {
  if (!record(v) || typeof v.x !== 'number' || typeof v.y !== 'number') return
  const p = { x: v.x, y: v.y }, n = length(p)
  if (!Number.isFinite(n) || n > 1e6 || (direction && n < 1e-9)) return
  return direction || n > 1 ? inputDirection(p, n) : p
}
function normalize(v: unknown, turn=false): LocalInput {
  if (!record(v)) return {}
  const move = vector(v.move, false), aim = vector(v.aim, true)
  const out: LocalInput = {}
  if (move && length(move)) out.move = move
  if (aim) out.aim = aim
  if (v.cancel === true) out.cancel = true
  else if (turn && v.turn===true && v.action===undefined) out.turn=true
  else if (record(v.action)) {
    const { kind } = v.action, dir = vector(v.action.dir, true)
    if (dir && (kind === 'throw' || kind === 'recall' || kind === 'kick' || kind === 'slash' || kind === 'dash')) {
      out.action = { kind, dir }
    }
  }
  return out
}
// 折返和普通招式互斥。早按與忙碌時直接丟棄，不進七刻緩衝。
export function seriesFrame(value: unknown, s: State): Frame {
  const v=record(value) ? value : {}
  const frame: Frame={A:{},B:{}}
  for (const p of s.players) {
    const entry=s.pending[p.id]
    const occupied=entry && entry.until>s.tick && matches(p,entry.command.kind)
    frame[p.id]=normalize(v[p.id],!s.result && !occupied && canTurn(p,s.series))
  }
  return frame
}

export function normalizeFrame(value: unknown, seats: 2 | 4 = 2): Frame {
  const v = record(value) ? value : {}
  const frame: Frame = { A: normalize(v.A), B: normalize(v.B) }
  if (seats === 4) {
    frame.C = normalize(v.C)
    frame.D = normalize(v.D)
  }
  return frame
}

function matches(p: Fighter, kind: Move) {
  const phase = p.blade.phase
  if (kind === 'dash') return true
  if (kind === 'recall') return phase === 'down'
  return kind === 'kick' ? phase !== 'held' : phase === 'held'
}

// 快照是在前一刻結尾。倒數在新的一刻開始遞減。
export function canStart(p: Fighter, kind: Move) {
  if (p.dead || p.stance || !matches(p, kind)) return false
  if (kind === 'dash') return !p.dash && p.cooldown <= 1
  if (kind === 'slash' || kind === 'kick') return p.recovery <= 1 && (!p.dash || p.dash.left <= c.chain)
  return !p.dash
}

export function interrupt(s: State, p: Fighter, events: Event[], reason: RecallStop) {
  if (p.stance?.kind === 'recall') {
    p.stance = null
    events.push(s.version !== legacyVersion ? { type: 'interrupt', id: p.id, reason } : { type: 'interrupt', id: p.id })
  }
}

export function prepare(s: State, p: Fighter, input: LocalInput, events: Event[]) {
  const { id } = p
  if (input.aim) p.face = input.aim
  if (input.move || input.cancel) interrupt(s, p, events, input.cancel ? 'cancel' : 'move')
  function reject(reason: RecallReject) {
    if (s.version !== legacyVersion) events.push({ type: 'recallRejected', id, reason })
  }
  let entry = s.pending[id]
  if (entry && (input.cancel || entry.until < s.tick || !matches(p, entry.command.kind))) {
    if (entry.command.kind === 'recall') reject(input.cancel ? 'canceled' : entry.until < s.tick ? 'expired' : 'unavailable')
    entry = undefined
  }
  if (input.turn && !entry && canTurn(p,s.series)) {
    const b=p.blade
    b.turnAt=b.age
    b.phase='hover'
    b.age=0
    events.push({type:'turn',id})
  }
  const cmd = input.action
  if (!entry && cmd && matches(p, cmd.kind)) entry = { command: cmd, until: s.tick + buffer }
  else if (cmd?.kind === 'recall') reject(entry ? 'occupied' : 'unavailable')
  if (entry?.command.kind === 'recall' && input.move) {
    reject('moving')
    entry = undefined
  }
  const ready = entry && canStart(p, entry.command.kind)
  p.cooldown = Math.max(0, p.cooldown - 1)
  p.recovery = Math.max(0, p.recovery - 1)
  delete s.pending[id]
  if (entry && ready) {
    start(p, entry.command, events)
    if (p.dash?.left === c.duration) s.paths[id] = [p.pos]
  } else if (entry) s.pending[id] = entry

  p.vel = p.dash || p.stance?.kind === 'recall' ? zero()
    : walkVelocity(p.vel, input.move, s.brake)
}

function start(p: Fighter, { kind, dir }: Command, events: Event[]) {
  events.push({ type: 'action', id: p.id, kind })
  p.face = dir
  if (kind === 'dash') {
    p.dash = { dir, left: c.duration }
    p.cooldown = c.cooldown
    return
  }
  const durations = { throw: c.windup, recall: c.recall, slash: c.slashTicks, kick: c.kickTicks }
  p.stance = { kind, dir, left: durations[kind] }
  if (kind === 'slash' || kind === 'kick') p.recovery = c.recovery
}

export function hold(p: Fighter) {
  p.blade = { phase: 'held', pos: p.pos, dir: p.face, age: 0 }
}

export function finish(p: Fighter, events: Event[]) {
  const { stance, id } = p
  if (stance && --stance.left === 0) {
    if (stance.kind === 'throw') {
      p.blade = { phase: 'out', pos: p.pos, dir: stance.dir, age: 0 }
      events.push({ type: 'launch', id })
    } else if (stance.kind === 'recall') {
      hold(p)
      events.push({ type: 'recalled', id })
    }
    p.stance = null
  }
  if (p.blade.phase === 'held') hold(p)
}
