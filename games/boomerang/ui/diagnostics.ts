import { dist, dot, length, sub, unit, wall, scale } from '../core/geometry.ts'
import { settings, type Fighter, type Input, type Vec } from '../index.ts'
import type { Mode } from '../protocol.ts'

function percentile(values: number[], fraction: number) {
  return [...values].sort((a,b) => a-b)[Math.ceil(values.length*fraction)-1]
}
const fmt = (n?: number) => n === undefined ? '—' : n.toFixed(1)
const pair = (v: number[]) => v.length < 20 ? '樣本不足' :
  fmt(percentile(v,0.95)) + '/' + (v.length < 100 ? '—' : fmt(percentile(v,0.99)))

export class Diagnostics {
  private frames: number[] = []
  private arrivals: number[] = []
  private errors: number[] = []
  private delays: number[] = []
  private start?: number
  private lastFrame?: number
  private lastPacket?: number
  private lastChange?: number
  private lastPos?: Vec
  private lastTick = -1
  private moving = false
  private duration = 0
  private longest = 0
  private longestFrame = 0
  private changes = 0
  private lag = 0
  private source: number[] = []
  private rtt: number[] = []
  private jitter: number[] = []
  private lastServer?: number
  private steps = 0
  private serverTime = 0
  private up = 0
  private down = 0
  private inputs = 0
  private packets = 0
  private time = 0
  private origin?: number
  private mode: Mode
  private axis?: Vec
  private steady = 0
  private straight = 0
  private backward = 0
  private reverseMm = 0
  private raw: number[] = []
  private applied = 0
  adjust(change?: { raw: number, applied: number }) {
    if (!change || !this.moving || this.raw.length >= 4096) return
    this.raw.push(change.raw*1000)
    this.applied += change.applied*1000
  }
  constructor(mode: Mode) { this.mode = mode }
  pause(now: number) {
    if (this.origin !== undefined) this.time += now-this.origin
    this.lastServer = undefined
    this.origin = this.start = this.lastFrame = this.lastPacket = this.lastChange = this.lastPos = undefined
    this.axis = undefined
    this.moving = false
  }
  bytes(up: number, down: number) {
    this.up += up
    this.down += down
  }
  pong(ms: number, delta?: number) {
    if (this.rtt.length >= 128) return
    this.rtt.push(ms)
    if (delta !== undefined) this.jitter.push(delta)
  }
  sent(input: Input, now: number, onset = now) {
    this.inputs++
    const moving = !!input.move && length(input.move) > 0
    if (!moving || !input.move || !this.axis || dist(this.axis,input.move) > 0.02 || input.action) {
      this.steady = now
      this.axis = moving ? input.move : undefined
    }
    if (moving !== this.moving) {
      this.start = moving ? onset : undefined
      this.moving = moving
      this.lastChange = this.lastFrame = this.lastPacket = undefined
    }
  }
  packet(tick: number, now: number, elapsed: number, error?: number) {
    this.origin ??= now
    if (tick <= this.lastTick) return
    const interval = this.lastServer === undefined ? undefined : elapsed-this.lastServer
    if (interval !== undefined && this.lastTick > 0) {
      this.steps += tick-this.lastTick
      this.serverTime += interval
    }
    this.lastServer = elapsed
    this.lastTick = tick
    this.packets++
    if (!this.moving) return
    if (this.lastPacket !== undefined && this.arrivals.length < 4096) this.arrivals.push(now-this.lastPacket)
    if (this.lastPacket !== undefined && interval !== undefined && this.source.length < 4096) this.source.push(interval)
    this.lastPacket = now
    if (error !== undefined && this.errors.length < 4096) this.errors.push(error*1000)
  }
  frame(pos: Vec, now: number, lag: number, self?: Fighter, mapId?: import('../core/maps.ts').FieldId) {
    // 只估計穩定滿速直行，不把轉向、出招或頂柱記成微抖。
    if (self && this.axis && length(this.axis) >= 0.98 && this.lastPos && this.lastFrame !== undefined &&
        now-this.steady > 300 && !self.dash && !self.stance && this.straight < 16384 &&
        dot(self.vel,unit(this.axis)) >= settings.run*0.97 &&
        wall(self.pos,scale(this.axis,0.3),settings.radius,mapId).time > 1) {
      this.straight++
      const delta = dot(sub(pos,this.lastPos),unit(this.axis))*1000
      if (delta < -1) { this.backward++; this.reverseMm -= delta }
    }
    const changed = this.lastPos && dist(this.lastPos,pos) > 0.001
    this.lastPos = pos
    if (!this.moving || this.frames.length >= 16384) return
    if (this.lastFrame !== undefined) {
      this.longestFrame = Math.max(this.longestFrame,now-this.lastFrame)
      this.frames.push(now-this.lastFrame)
      this.duration += now-this.lastFrame
      this.lag += lag
      if (changed) this.changes++
    }
    this.lastFrame = now
    this.lastChange ??= now
    this.longest = Math.max(this.longest,now-this.lastChange)
    if (changed) {
      this.lastChange = now
      if (this.start !== undefined && this.delays.length < 2048) this.delays.push(now-this.start)
      this.start = undefined
    }
  }
  values(now: number) {
    const seconds = (this.time + (this.origin === undefined ? 0 : now-this.origin))/1000
    const rate = (n: number) => seconds > 0 ? n/seconds : undefined
    return {
      changes: this.duration >= 500 ? this.changes*1000/this.duration : undefined,
      longest: this.frames.length ? this.longest : undefined,
      lag: this.frames.length ? this.lag/this.frames.length : undefined,
      delay: percentile(this.delays,0.5), error: percentile(this.errors,0.95),
      corrections: this.errors.filter(v => v > 1).length,
      gap95: percentile(this.arrivals,0.95), gap99: percentile(this.arrivals,0.99),
      raf95: percentile(this.frames,0.95), raf99: percentile(this.frames,0.99),
      up: rate(this.up), down: rate(this.down), hz: rate(this.packets), input: rate(this.inputs),
      tps: this.serverTime > 0 ? this.steps*1000/this.serverTime : undefined,
    }
  }
  summary(now: number) {
    const v = this.values(now)
    const predicted = this.mode === 'D' || this.mode === 'D+'
    return [
      this.mode + ' · 移動 ' + fmt(this.duration/1000) + ' 秒 · 位置更新 ' + fmt(v.changes) + '/秒',
      'p95/p99 ms · 幀 ' + pair(this.frames),
      '發送 ' + pair(this.source) + ' · 抵達 ' + pair(this.arrivals),
      '最長幀 ' + fmt(this.longestFrame || undefined) + ' · 位置停滯 ' + fmt(v.longest) + ' ms',
      'RTT 中位 ' + fmt(percentile(this.rtt,0.5)) + ' · 抖動中位 ' + fmt(percentile(this.jitter,0.5)) + ' ms',
      '起步中位 ' + fmt(v.delay) + ' ms（' + this.delays.length + ' 次）',
      '插值落後均值 ' + fmt(v.lag) + ' ms' + (predicted ? '（對手）' : ''),
      ...(predicted ? ['預測 p95 ' + (this.errors.length < 20 ? '樣本不足' : fmt(v.error)+' mm') +
        ' · 修正 ' + v.corrections + ' 次',
        '原始差 p95 ' + (this.raw.length < 20 ? '—' : fmt(percentile(this.raw,0.95))) + ' mm · 校正 ' + fmt(this.applied) + ' mm',
        '滿速逆移 ' + this.backward + '/' + this.straight + ' 幀 · ' + fmt(this.reverseMm) + ' mm'] : []),
      fmt(v.tps) + ' TPS · 收 ' + fmt(v.hz) + ' Hz · 輸入 ' + fmt(v.input) + ' Hz',
      '↑' + fmt(v.up) + ' ↓' + fmt(v.down) + ' B/s',
    ].join('\n')
  }
}
