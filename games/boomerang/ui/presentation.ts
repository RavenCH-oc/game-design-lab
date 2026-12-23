import { canStart, normalizeFrame, settings, type Event, type Fighter, type Input, type Snapshot, type Vec } from '../index.ts'
import { add, bounds, crossesVoid, dashStep, dist, scale, slide, sub, walkVelocity, wall, zero } from '../core/geometry.ts'
import type { Mode } from '../protocol.ts'

const ms = 1000 / 60
type Sample = { seq: number, at: number, input: Input }
const mix = (a: Vec, b: Vec, t: number) => add(a, sub(b,a), t)

function clearLine(a: Vec, b: Vec, tick: number, airborne: boolean) {
  return wall(a,sub(b,a),settings.radius).time >= 1 && (airborne || !crossesVoid(a,b,bounds(tick)))
}

// 只移動顯示用座標。撞柱、命中或狀態轉換時不連接兩段軌跡。
function between(a: Snapshot, b: Snapshot, tick: number) {
  if (a.tick === b.tick || tick >= b.tick) return b
  const t = (tick - a.tick) / (b.tick - a.tick)
  const out = structuredClone(a)
  out.tick = Math.floor(tick)
  for (const i of [0,1] as const) {
    const p = out.players[i], q = b.players[i]
    if (!!p.dash === !!q.dash && dist(p.pos,q.pos) <= (b.tick-a.tick) * (p.dash ? 0.251 : 0.085) &&
        clearLine(p.pos,q.pos,b.tick,!!p.dash)) p.pos = mix(p.pos,q.pos,t)
    const blade = p.blade, next = q.blade
    if (blade.phase === 'held') blade.pos = p.pos
    else if ((blade.phase === 'out' || blade.phase === 'back') && blade.phase === next.phase &&
      wall(blade.pos,sub(next.pos,blade.pos),settings.blade).time >= 1) {
      blade.pos = mix(blade.pos,next.pos,t)
    }
  }
  return out
}

// 不建立對手輸入或推斷命中。以本機送出時間切成 60 Hz 步，指令只套用在區段首刻。
export function predict(world: Snapshot, history: Sample[], now: number): Fighter {
  const p = structuredClone(world.players[0])
  const path = [p.pos]
  const first = history[0]
  if (!first || world.result) return p
  const count = Math.min(30, 1 + Math.floor((now-first.at)/ms + 1e-6))
  let index = 0, until = 0, held: Input = {}
  for (let n=0; n<count; n++) {
    const tick = world.tick + n + 1
    if (bounds(tick).tick === tick) break
    const item = history[index]
    let input: Input = n < until ? held : {}
    // 同一刻連續更新只留最新移動，不吞掉緊接著的單次操作。
    if (item && Math.round((item.at-first.at)/ms) <= n) {
      index++
      input = item.input
      while (!input.action && !input.cancel && index < history.length &&
        Math.round((history[index]!.at-first.at)/ms) <= n) input = history[index++]!.input
      held = { move: input.move, aim: input.aim }
      until = n + 9
    }
    if ((input.cancel || input.move) && p.stance?.kind === 'recall') p.stance = null
    const cmd = input.action
    const ready = cmd && canStart(p,cmd.kind)
    p.cooldown = Math.max(0,p.cooldown-1)
    p.recovery = Math.max(0,p.recovery-1)
    if (cmd && ready) {
      const { kind, dir } = cmd
      if (kind === 'dash') {
        p.dash = { dir, left: settings.duration }
        p.cooldown = settings.cooldown
        path.splice(0,path.length,p.pos)
      } else if (kind !== 'recall' || !input.move) {
        const duration = { throw: settings.windup, slash: settings.slashTicks, kick: settings.kickTicks, recall: settings.recall }
        p.stance = { kind, dir, left: duration[kind] }
        if (kind === 'kick' || kind === 'slash') p.recovery = settings.recovery
      }
    }
    if (p.dash) {
      p.vel = zero()
      const last = --p.dash.left === 0
      const landing = dashStep(path,p.dash.dir,tick,last)
      if (landing.how === 'fall') return structuredClone(world.players[0])
      p.pos = landing.pos
      if (last) p.dash = null
    } else {
      p.vel = p.stance?.kind === 'recall' ? zero() : walkVelocity(p.vel,input.move,world.brake)
      for (const next of slide(p.pos,scale(p.vel,1/60))) {
        if (crossesVoid(p.pos,next,bounds(tick))) return structuredClone(world.players[0])
        p.pos = next
      }
    }
    if (p.stance && --p.stance.left <= 0) p.stance = null
  }
  if (p.blade.phase === 'held') p.blade.pos = p.pos
  return p
}

export class Presentation {
  private buffer: Snapshot[] = []
  private history: Sample[] = []
  private continuation?: Sample
  private mode: Mode = 'A'
  private anchor = 0
  private cursor = 0
  private received = -Infinity
  private offset = zero()
  private corrected = 0
  private lastDraw = -Infinity
  lag = 0
  get pending() { return this.history.length }
  reset() {
    this.buffer = []
    this.history = []
    this.continuation = undefined
    this.offset = zero()
    this.received = this.lastDraw = -Infinity
    this.cursor = this.lag = 0
  }
  sent(seq: number, input: Input, at: number) {
    if (this.mode !== 'D' || !this.buffer.length) return
    this.history.push({ seq, input: normalizeFrame({ A:input }).A, at })
    if (this.history.length > 32) this.history.shift()
  }
  private local(world: Snapshot, now: number) {
    // 若最新動作已獲確認，只能短暫沿用移動。絕不沿用招式或取消。
    const held = this.continuation
    const samples = !this.history.length && held && now >= held.at && now-held.at < 150 ? [held] : this.history
    const p = predict(world,samples,now)
    const adjusted = add(p.pos,this.offset,Math.max(0,1-(now-this.corrected)/75))
    if (!clearLine(p.pos,adjusted,world.tick,!!p.dash)) return p
    return { ...p, pos: adjusted, blade: p.blade.phase === 'held' ? { ...p.blade,pos:adjusted } : p.blade }
  }
  receive(mode: Mode, world: Snapshot, events: Event[], ack: number, now: number, end = false) {
    const prev = this.buffer.at(-1)
    if (end || world.result) { this.reset(); return }
    if (prev && mode === this.mode && world.tick < prev.tick) return
    const gap = now-this.received > 200
    const cut = events.some(e => !['action','warning'].includes(e.type))
    const restart = !prev || this.mode !== mode || gap || world.tick-prev.tick > 12
    if (restart) this.reset()
    this.mode = mode
    let error: number | undefined
    if (mode === 'D' && prev && !restart && (this.history.length || this.continuation)) {
      const before = this.local(prev,now)
      const confirmed = this.history.find(h => h.seq === ack)
      if (cut || !confirmed?.input.move) this.continuation = undefined
      else this.continuation = { seq:ack, input:{ move:confirmed.input.move }, at:now+ms }
      this.history = this.history.filter(h => h.seq > ack && now-h.at < 500)
      const after = predict(world,this.history,now)
      error = dist(before.pos,after.pos)
      this.offset = !cut && error > 0.001 && error <= 0.25 && !!before.dash === !!after.dash &&
        clearLine(after.pos,before.pos,world.tick,!!after.dash) ? sub(before.pos,after.pos) : zero()
      this.corrected = now
    } else this.offset = zero()
    this.received = now
    if (restart || cut || mode === 'A' || mode === 'B') {
      this.buffer = []
      this.cursor = world.tick
      this.anchor = now - (world.tick-3)*ms
    }
    if (this.buffer.at(-1)?.tick === world.tick) this.buffer.pop()
    this.buffer.push(world)
    if (this.buffer.length > 16) this.buffer.shift()
    return error
  }
  draw(now: number, fallback: Snapshot) {
    const latest = this.buffer.at(-1)
    if (!latest || this.mode === 'A' || this.mode === 'B') return fallback
    if (now-this.received > 200 || (this.lastDraw >= 0 && now-this.lastDraw > 200)) {
      this.reset()
      return fallback
    }
    this.lastDraw = now
    // 初始落後三刻。無下一筆時保持，不向外推算；集中到達時限制積壓。
    if (latest.tick-(now-this.anchor)/ms > 6) this.anchor = now-(latest.tick-3)*ms
    this.cursor = Math.min(latest.tick,Math.max(this.cursor,(now-this.anchor)/ms,this.buffer[0]!.tick))
    while (this.buffer.length > 1 && this.buffer[1]!.tick <= this.cursor) this.buffer.shift()
    const view = between(this.buffer[0]!,this.buffer[1] ?? latest,this.cursor)
    this.lag = (latest.tick-this.cursor)*ms
    if (this.mode === 'C') return view
    const self = this.local(latest,now)
    // 已離手的鏢沿用 C 的公開軌跡，預測不決定離手、拾取或命中。
    if (self.blade.phase !== 'held') self.blade = view.players[0].blade
    return { ...view, players: [self,view.players[1]] as [Fighter,Fighter] }
  }
}
