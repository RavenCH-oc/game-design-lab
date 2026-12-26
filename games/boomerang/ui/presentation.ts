import { canStart, normalizeFrame, settings, type Event, type Fighter, type Input, type Snapshot, type Vec } from '../index.ts'
import { add, bounds, crossesVoid, dashStep, dist, scale, slide, sub, unit, walkVelocity, wall, zero } from '../core/geometry.ts'
import type { Mode } from '../protocol.ts'

const ms = 1000 / 60
type Sample = { seq: number, at: number, input: Input }
const mix = (a: Vec, b: Vec, t: number) => add(a, sub(b,a), t)

function clearLine(a: Vec, b: Vec, tick: number, airborne: boolean, mapId?: Snapshot['mapId']) {
  return wall(a,sub(b,a),settings.radius,mapId).time >= 1 && (airborne || !crossesVoid(a,b,bounds(tick),mapId))
}

// 僅處理顯示。撞柱、命中及接拾已由收件端切段。
function between(a: Snapshot, b: Snapshot, tick: number, smoothFlight: boolean) {
  if (a.tick === b.tick || tick >= b.tick) return b
  const t = (tick - a.tick) / (b.tick - a.tick)
  const out = structuredClone(a)
  out.tick = Math.floor(tick)
  for (const [i,p] of out.players.entries()) {
    const q = b.players[i]!
    if (p.dead || q.dead) continue
    if (!!p.dash === !!q.dash && dist(p.pos,q.pos) <= (b.tick-a.tick) * (p.dash ? 0.251 : 0.085) &&
        clearLine(p.pos,q.pos,b.tick,!!p.dash,b.mapId)) p.pos = mix(p.pos,q.pos,t)
    const blade = p.blade, next = q.blade
    if (blade.phase === 'held') blade.pos = p.pos
    else if (smoothFlight && blade.phase !== 'down' && next.phase !== 'held' && next.phase !== 'down') {
      // 公開的 age 可定位停留開始及結束。分段到達折返點，絕不跨停留抄近路。
      const delta = sub(next.pos,blade.pos)
      if (wall(blade.pos,delta,settings.blade,b.mapId).time < 1) continue
      const elapsed = tick-a.tick
      if (blade.phase === next.phase) {
        if (blade.phase !== 'hover') blade.pos = mix(blade.pos,next.pos,t)
        blade.age += elapsed
      } else if (blade.phase === 'out' && next.phase === 'hover') {
        const left = settings.outgoing-blade.age
        if (elapsed >= left) p.blade = { ...next,age:elapsed-left }
        else {
          blade.pos = mix(blade.pos,next.pos,elapsed/left)
          blade.age += elapsed
        }
      } else if (blade.phase === 'hover' && next.phase === 'back') {
        const age = elapsed+blade.age-settings.hover
        if (age < 0) blade.age += elapsed
        else p.blade = { ...next,age,pos:mix(blade.pos,next.pos,next.age ? age/next.age : 0) }
      }
      if (p.blade.phase === 'back' && dist(blade.pos,next.pos)>1e-9) p.blade.dir = unit(delta)
    } else if ((blade.phase === 'out' || blade.phase === 'back') && blade.phase === next.phase &&
      wall(blade.pos,sub(next.pos,blade.pos),settings.blade,b.mapId).time >= 1) {
      blade.pos = mix(blade.pos,next.pos,t)
    }
  }
  return out
}

type Timing = { localTick: number }

// 不建立對手輸入或推斷命中。以本機送出時間切成 60 Hz 步，指令只套用在區段首刻。
export function predict(world: Snapshot, history: Sample[], now: number, timing?: Timing): Fighter {
  let simulated = world.tick
  let waiting: Fighter['stance'] = null
  const p = structuredClone(world.players[0])
  const path = [p.pos]
  const first = history[0]
  if (!first || world.result || p.dead) return p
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
      const landing = dashStep(path,p.dash.dir,tick,last,world.mapId)
      if (landing.how === 'fall') return structuredClone(world.players[0])
      p.pos = landing.pos
      if (last) p.dash = null
    } else {
      p.vel = p.stance?.kind === 'recall' ? zero() : walkVelocity(p.vel,input.move,world.brake)
      for (const next of slide(p.pos,scale(p.vel,1/60),world.mapId)) {
        if (crossesVoid(p.pos,next,bounds(tick),world.mapId)) return structuredClone(world.players[0])
        p.pos = next
      }
    }
    simulated = tick
    if (p.stance && --p.stance.left <= 0) {
      if (p.stance.kind === 'throw') waiting = p.stance
      p.stance = null
    }
  }
  if (timing) {
    timing.localTick = simulated
    // 前搖結束仍等權威離手。保留鎖定方向及零剩餘刻，不重開九刻預覽。
    if (!p.stance && !p.dash && p.blade.phase === 'held') p.stance = waiting
  }
  if (p.blade.phase === 'held') p.blade.pos = p.pos
  return p
}

// 只有 D+ 使用這個子刻取樣器。首刻照常立即回饋，僅對下一步的合法步行位移取樣。
function continuous(world: Snapshot, samples: Sample[], now: number, timing?: Timing) {
  const first = samples[0]
  const p = predict(world,samples,now,timing)
  if (!first || p.dash || world.result) return p
  const phase = (now-first.at)/ms
  const t = phase-Math.floor(phase+1e-6)
  if (t <= 0 || phase < -1 || phase >= 29) return p
  const q = predict(world,samples,now+ms)
  if (!q.dash && dist(p.pos,q.pos) <= settings.run/60 + 1e-9 &&
      clearLine(p.pos,q.pos,world.tick,false,world.mapId)) {
    p.pos = mix(p.pos,q.pos,t)
    if (p.blade.phase === 'held') p.blade.pos = p.pos
  }
  return p
}

export class Presentation {
  private buffer: Snapshot[] = []
  private history: Sample[] = []
  private continuation?: Sample
  private mapId?: Snapshot['mapId']
  private mode: Mode = 'A'
  private anchor = 0
  private cursor = 0
  private received = -Infinity
  private offset = zero()
  private corrected = 0
  private lastDraw = -Infinity
  private lastSample?: Snapshot
  private holdOnGap: boolean
  held = false
  constructor(holdOnGap = false) {
    this.holdOnGap = holdOnGap
  }
  lag = 0
  localTick = 0
  // 僅供診斷，區分未套偏移的預測差與實際消退、立即套用的修正量。
  correction?: { raw: number, applied: number }
  get pending() { return this.history.length }
  reset() {
    this.held = false
    this.lastSample = undefined
    this.correction = undefined
    this.buffer = []
    this.history = []
    this.continuation = undefined
    this.offset = zero()
    this.received = this.lastDraw = -Infinity
    this.cursor = this.lag = 0
  }
  sent(seq: number, input: Input, at: number) {
    const world = this.buffer.at(-1)
    if ((this.mode !== 'D' && this.mode !== 'D+') || !world) return
    this.correction = undefined
    const held = this.continuation
    const bridge = this.mode === 'D+' && !this.history.length && held?.input.move &&
      at-held.at < 150 && input.move && dist(input.move,held.input.move) < 1e-6
    const previous = bridge ? this.raw(world,at) : undefined
    this.history.push({ seq, input: normalizeFrame({ A:input }).A, at })
    if (this.history.length > 32) this.history.shift()
    // 已確認的移動交給下一個未確認樣本時，重設時間原點但保留當下的顯示位置。
    if (previous && !input.action && !input.cancel) {
      const next = continuous(world,this.history,at)
      this.reconcile(previous,next,world.tick,at,false)
    }
  }
  private reconcile(before: Fighter, after: Fighter, tick: number, now: number, cut: boolean) {
    const raw = dist(before.pos,after.pos)
    const age = Math.min(1,Math.max(0,(now-this.corrected)/75))
    const applied = dist(this.offset,zero())*age
    before = this.adjust(before,tick,now)
    const error = dist(before.pos,after.pos)
    this.offset = !cut && error > 0.001 && error <= 0.25 && !!before.dash === !!after.dash &&
      clearLine(after.pos,before.pos,tick,!!after.dash,this.mapId) ? sub(before.pos,after.pos) : zero()
    this.corrected = now
    this.correction = { raw, applied: applied + dist(before.pos,add(after.pos,this.offset)) }
    return error
  }
  private raw(world: Snapshot, now: number, timing?: Timing) {
    if (this.mode === 'D+') {
      const held = this.continuation
      const samples = !this.history.length && held && now-held.at < 150 ? [held] : this.history
      return continuous(world,samples,now,timing)
    }
    const held = this.continuation
    const samples = !this.history.length && held && now >= held.at && now-held.at < 150 ? [held] : this.history
    return predict(world,samples,now,timing)
  }
  private local(world: Snapshot, now: number) {
    this.localTick = world.tick
    return this.adjust(this.raw(world,now,this),world.tick,now)
  }
  private adjust(p: Fighter, tick: number, now: number) {
    const adjusted = add(p.pos,this.offset,Math.max(0,1-(now-this.corrected)/75))
    if (!clearLine(p.pos,adjusted,tick,!!p.dash,this.mapId)) return p
    return { ...p, pos: adjusted, blade: p.blade.phase === 'held' ? { ...p.blade,pos:adjusted } : p.blade }
  }
  receive(mode: Mode, world: Snapshot, events: Event[], ack: number, now: number, end = false) {
    this.correction = undefined
    const prev = this.buffer.at(-1)
    if (end || world.result) { this.reset(); return }
    if (prev && mode === this.mode && world.tick < prev.tick) return
    const gap = now-this.received > 200
    const cut = events.some(e => !['action','warning'].includes(e.type))
    const restart = !prev || this.mapId !== world.mapId || prev.players.length !== world.players.length || this.mode !== mode || gap || world.tick-prev.tick > 12
    if (restart) this.reset()
    this.mode = mode
    this.mapId = world.mapId
    let error: number | undefined
    if ((mode === 'D' || mode === 'D+') && prev && !restart && (this.history.length || this.continuation)) {
      const before = this.raw(prev,now)
      const confirmed = this.history.find(h => h.seq === ack)
      if (cut || !confirmed?.input.move) this.continuation = undefined
      else this.continuation = { seq:ack, input:{ move:confirmed.input.move }, at:now+ms }
      this.history = this.history.filter(h => h.seq > ack && now-h.at < 500)
      const after = this.raw(world,now)
      error = this.reconcile(before,after,world.tick,now,cut)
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
    // 僅供短斷流對照。在前景持續繪製時最多多留 120 ms，既不延伸運動也不推算命中。
    this.held = false
    if (this.holdOnGap && this.lastSample && this.mode === 'D+' && latest && !fallback.result &&
        now-this.received > 200 && now-this.received <= 320 && now-this.lastDraw <= 100) {
      this.held = true
      this.lastDraw = now
      return this.lastSample
    }
    this.localTick = fallback.tick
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
    const view = between(this.buffer[0]!,this.buffer[1] ?? latest,this.cursor,this.mode !== 'C')
    this.lag = (latest.tick-this.cursor)*ms
    if (this.mode === 'C') return view
    const self = this.local(latest,now)
    // 已離手的鏢沿用遠端公開軌跡，預測不決定離手、拾取或命中。
    if (self.blade.phase !== 'held') self.blade = view.players[0].blade
    const sample = { ...view, players: [self,view.players[1], ...view.players.slice(2)] as Snapshot['players'] }
    if (this.holdOnGap && this.mode === 'D+') this.lastSample = sample
    return sample
  }
}
