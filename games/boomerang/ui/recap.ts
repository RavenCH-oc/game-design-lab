import { gameInfo } from '../core/config.ts'
import type { Event, Snapshot } from '../core/types.ts'

export type Moment = { view: Snapshot, events: Event[] }
const capacity = 6 * gameInfo.hz + 1
export const milliseconds = (tick: number) => tick * 1000 / gameInfo.hz

// 僅持有單機 tick 已產出的公開快照。環狀緩衝保留兩個端點，淘汰後跟看不覆蓋本人最後一戰。
export class Recap {
  private slots: Moment[] = []
  private start = 0
  private end = -1
  private cursor = 0
  private previous = 0
  private stopped = false
  playing = false
  speed = 0.5

  get first() { return this.start }
  get last() { return this.end }
  get tick() { return Math.floor(this.cursor) }

  clear() {
    this.slots = []
    this.start = this.cursor = 0
    this.end = -1
    this.stopped = this.playing = false
  }

  remember(view: Snapshot, events: Event[] = []) {
    if (this.stopped) return
    const t = view.tick
    if (t !== this.end + 1) throw Error('回看片段必須逐刻加入')
    this.slots[t % capacity] = { view, events }
    this.start = Math.max(0, t - capacity + 1)
    this.end = t
    this.stopped = !!view.result || !!view.players[0].dead
  }

  at(tick: number): Moment {
    if (!Number.isInteger(tick) || tick < this.start || tick > this.end) throw RangeError('回看刻數超出片段')
    return this.slots[tick % capacity]!
  }

  seek(tick: number) {
    this.playing = false
    this.cursor = Math.max(this.start, Math.min(this.end, Math.floor(tick)))
  }

  play(now: number) {
    if (this.tick >= this.end || this.tick < this.start) this.seek(this.start)
    this.previous = now
    this.playing = this.tick < this.end
  }

  frame(now: number) {
    if (this.playing) {
      this.cursor += Math.max(0, Math.min(250, now - this.previous)) * this.speed * gameInfo.hz / 1000
      this.previous = Math.max(this.previous, now)
      if (this.cursor >= this.end) this.seek(this.end)
    }
    return this.at(this.tick)
  }
}
