import type { Passage } from '../core/contact.ts'
import { gameInfo } from '../core/config.ts'
import type { Event, Seat, Snapshot } from '../core/types.ts'

export type Moment = { view: Snapshot, events: Event[], trace?: Passage[] }
export const runThreshold = 0.13, stopSeconds = 0.14
export type ReviewMarks = { stopped: Partial<Record<Seat,number>>, eliminated: Seat[] }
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

  // 戰例只使用內建合成資料，保留完整終局，包括 A 先淘汰的混戰。
  static example(moments: Moment[]) {
    if (moments.length < 2 || !moments.at(-1)?.view.result || moments.some((m,k)=>m.view.tick !== k)) {
      throw Error('戰例缺少完整的逐刻快照')
    }
    const clip = new Recap()
    clip.slots = moments
    clip.end = moments.length - 1
    clip.stopped = true
    return clip
  }

  clear() {
    this.slots = []
    this.start = this.cursor = 0
    this.end = -1
    this.stopped = this.playing = false
  }

  remember(view: Snapshot, events: Event[] = [], trace?: Passage[]) {
    if (this.stopped) return
    const t = view.tick
    if (t !== this.end + 1) throw Error('回看片段必須逐刻加入')
    this.slots[t % capacity] = trace?.length ? { view, events, trace } : { view, events }
    this.start = Math.max(0, t - capacity + 1)
    this.end = t
    this.stopped = !!view.result || !!view.players[0].dead
  }

  at(tick: number): Moment {
    if (!Number.isInteger(tick) || tick < this.start || tick > this.end) throw RangeError('回看刻數超出片段')
    return this.slots[tick % this.slots.length]!
  }

  // 最末刻也保留本刻淘汰位置。急停只回看姿勢所需的短窗，不能依賴上一次畫的是哪一刻。
  marks(): ReviewMarks {
    const t = this.tick, { events, view } = this.at(t)
    const stopped: ReviewMarks['stopped'] = {}
    const eliminated = events.flatMap(e=>e.type==='death' ? [e.id] : [])
    for (const [i,p] of view.players.entries()) {
      if (p.dead || Math.hypot(p.vel.x,p.vel.y)>runThreshold) continue
      for (let k=t-1;k>=this.first && t-k<=Math.ceil(stopSeconds*gameInfo.hz);k--) {
        const { vel } = this.at(k).view.players[i]!
        if (Math.hypot(vel.x,vel.y)>runThreshold) {
          stopped[p.id] = (k+1)/gameInfo.hz
          break
        }
      }
    }
    return { stopped, eliminated }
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
