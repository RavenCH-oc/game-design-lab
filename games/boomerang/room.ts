import { createState, snapshot, step, type Event, type Frame, type Input, type Seat } from './index.ts'
import { grace, type Mode, type Packet, type Response, type Update } from './protocol.ts'

export type Peer = { send: (m: Response) => void, close: () => void }
const seats = ['A','B'] as const

class Slot {
  peer?: Peer
  token = ''
  deadline = Infinity
  ready = false
  ack = 0
  queue: Packet[] = []
  held: Input = {}
  until = 0
  clear() {
    this.held = {}
    this.queue.length = 0
    this.ready = false
  }
  accept(p: Packet, tick: number) {
    const last = this.queue.at(-1)
    if (p.seq <= (last?.seq ?? this.ack) || p.tick < Math.max(0,tick - 30) || p.tick > tick) return false
    // 連續移動只留最新值。單次操作各占一刻，不覆寫也不重送。
    if (last && !last.input.action && !last.input.cancel) this.queue.pop()
    if (this.queue.length >= 4) return false
    this.queue.push(p)
    return true
  }
  take(tick: number): Input {
    const p = this.queue.shift()
    if (p) {
      this.ack = p.seq
      if (tick - p.tick <= 30) {
        this.held = { move: p.input.move, aim: p.input.aim }
        this.until = tick + 9
        return p.input
      }
    }
    return tick < this.until ? this.held : {}
  }
}

export class Room {
  slots = { A: new Slot(), B: new Slot() }
  state = createState(42)
  frames: Frame[] = []
  phase: Update['phase'] = 'lobby'
  forfeit: Seat | null = null
  match: string
  cursor = 0
  tps = 0
  private firstStep?: number
  private elapsed = 0
  expires: number
  private id: () => string
  constructor(now: number, id: () => string) {
    this.id = id
    this.match = id()
    this.expires = now + 120_000
  }
  attach(peer: Peer, now: number, token?: string) {
    const seat = seats.find(s => {
      const slot = this.slots[s]
      return token ? slot.token === token && now < slot.deadline : !slot.token
    })
    if (!seat || now >= this.expires) return
    const slot = this.slots[seat], old = slot.peer
    slot.peer = peer
    slot.deadline = Infinity
    slot.token = this.id()
    slot.clear()
    old?.close()
    return seat
  }
  detach(seat: Seat, peer: Peer, now: number) {
    const slot = this.slots[seat]
    if (slot.peer !== peer) return
    slot.peer = undefined
    slot.clear()
    slot.deadline = now + grace
    this.publish()
  }
  mode: Mode = 'A'
  revision = 0
  select(seat: Seat, match: string, mode: Mode) {
    if (seat !== 'A' || this.phase === 'play' || this.forfeit || match !== this.match) return
    if (mode !== this.mode) {
      this.mode = mode
      this.revision++
      for (const slot of Object.values(this.slots)) slot.ready = false
    }
    this.publish()
  }
  ready(seat: Seat, match: string, revision: number) {
    if (revision !== this.revision) return
    if (this.phase === 'play' || this.forfeit || match !== this.match) return
    this.slots[seat].ready = true
    if (seats.every(s => this.slots[s].peer && this.slots[s].ready)) {
      this.phase = 'play'
      this.state = createState(42)
      this.frames = []
      this.match = this.id()
      this.expires = Infinity
      this.cursor = this.tps = this.elapsed = 0
      this.firstStep = undefined
      this.forfeit = null
      for (const slot of Object.values(this.slots)) {
        slot.clear()
        slot.ack = 0
      }
    }
    this.publish()
  }
  input(seat: Seat, p: Packet) {
    return this.phase === 'play' && p.match === this.match && !!this.slots[seat].peer &&
      this.slots[seat].accept(p, this.state.tick)
  }
  publish(batch: Event[] = [], target?: Seat) {
    const events = batch.map(event => ({ id: ++this.cursor, event }))
    const world = snapshot(this.state)
    const connected = seats.filter(s => this.slots[s].peer)
    const ready = seats.filter(s => this.slots[s].ready)
    for (const s of connected) {
      if (target && target !== s) continue
      const slot = this.slots[s]
      slot.peer!.send({ type: 'world', mode: this.mode, revision: this.revision, phase: this.phase, match: this.match, world, events,
        connected, ready, cursor: this.cursor, ack: slot.ack, forfeit: this.forfeit, tps: this.tps, elapsed: this.elapsed })
    }
  }
  // 同一刻先結算核心，再檢查房間棄權。回傳 false 時由服務釋放。
  advance(now: number) {
    const expired = seats.find(s => this.slots[s].deadline <= now)
    if (now >= this.expires || seats.every(s => this.slots[s].deadline <= now)) return false
    if (this.phase !== 'play') {
      if (expired && !this.forfeit && seats.some(s => this.slots[s].peer)) return false
      return true
    }
    this.firstStep ??= now
    this.elapsed = Math.round((now-this.firstStep)*10)/10
    const { A, B } = this.slots
    const tick = this.state.tick
    const next = step(this.state, { A: A.take(tick), B: B.take(tick) })
    this.state = next.state
    this.frames.push(next.frame)
    if (this.state.result || expired) {
      this.phase = 'end'
      if (!this.state.result && expired) this.forfeit = expired
      this.expires = now + (this.forfeit ? 15_000 : 120_000)
      A.clear()
      B.clear()
    }
    if (this.mode === 'B' || next.events.length || this.phase === 'end' || this.state.tick % 3 === 0) this.publish(next.events)
    return true
  }
  dispose() {
    for (const slot of Object.values(this.slots)) {
      slot.clear()
      slot.peer?.close()
      slot.peer = undefined
      slot.token = ''
    }
    this.frames = []
  }
}
