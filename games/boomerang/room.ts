import { createBot, createState, player, snapshot, step, view, type Bot, type Event, type Frame, type Input, type Seat, type State } from './index.ts'
import { defaultMode, defaultSetup, grace, type Mode, type Packet, type Response, type Setup, type Update } from './protocol.ts'
import { lineup, seatIds, type ActorId, type Cast } from './roster.ts'
import type { MapId } from './core/maps.ts'

export type Peer = { send: (m: Response) => void, close: (reason?: 'released') => void }
export type RoomOptions = {
  setup?: Setup, mode?: Mode, graceMs?: 10000 | 30000, seed?: number, fixedSeed?: boolean
}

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
  readonly slots = { A: new Slot(), B: new Slot(), C: new Slot(), D: new Slot() }
  readonly humans: Seat[]
  readonly graceMs: number
  readonly setup: Setup
  readonly cast = lineup()
  private playingCast: Cast = lineup()
  private bots: Partial<Record<Seat, Bot>> = {}
  private departed = new Set<Seat>()
  private round = 0
  private seed: number
  private fixedSeed: boolean
  state: State
  frames: Frame[] = []
  phase: Update['phase'] = 'lobby'
  forfeit: Seat | null = null
  match: string
  mode: Mode
  revision = 0
  cursor = 0
  tps = 0
  private firstStep?: number
  private elapsed = 0
  expires: number
  private id: () => string
  constructor(now: number, id: () => string, options: RoomOptions = {}) {
    this.id = id
    this.match = id()
    this.expires = now + 120_000
    this.graceMs = options.graceMs ?? grace
    this.setup = { ...options.setup ?? defaultSetup }
    this.mode = options.mode ?? defaultMode
    this.humans = seatIds.slice(0, this.setup.humans)
    this.seed = options.seed ?? 42
    this.fixedSeed = options.fixedSeed ?? false
    this.state = this.newState()
  }
  private newState() {
    const { mapId, seats } = this.setup
    const original = seats === 2 && mapId === 'island-3'
    return createState(this.seed, 'duel', 'C150', original ? undefined : mapId, seats)
  }
  attach(peer: Peer, now: number, token?: string, actor?: ActorId) {
    const seat = this.humans.find(s => {
      const slot = this.slots[s]
      return token ? slot.token === token && now < slot.deadline :
        this.phase === 'lobby' && !slot.token
    })
    if (!seat || now >= this.expires) return
    const slot = this.slots[seat], old = slot.peer
    slot.peer = peer
    slot.deadline = Infinity
    slot.token = this.id()
    slot.clear()
    if (!token && actor && this.cast[seat] !== actor) {
      this.cast[seat] = actor
      // 房主入場才建立第一份方案。後到席位若帶入不同造型，原有確認和在途準備都失效。
      if (seat !== 'A') this.revise()
    }
    old?.close('released')
    return seat
  }
  detach(seat: Seat, peer: Peer, now: number, voluntary = false) {
    const slot = this.slots[seat]
    if (slot.peer !== peer) return
    slot.peer = undefined
    slot.clear()
    slot.deadline = now + (voluntary ? 0 : this.graceMs)
    this.publish()
  }
  private editable(seat: Seat, match: string) {
    return !!this.slots[seat].peer && this.phase !== 'play' && !this.forfeit &&
      !this.departed.size && match === this.match
  }
  private revise() {
    this.revision++
    for (const slot of Object.values(this.slots)) slot.ready = false
  }
  select(seat: Seat, match: string, mode: Mode) {
    if (seat !== 'A' || !this.editable(seat, match)) return
    if (mode !== this.mode) {
      this.mode = mode
      this.revise()
    }
    this.publish()
  }
  map(seat: Seat, match: string, mapId: MapId) {
    if (seat !== 'A' || !this.editable(seat, match)) return
    if (mapId !== this.setup.mapId) {
      this.setup.mapId = mapId
      if (this.phase === 'lobby') this.state = this.newState()
      this.revise()
    }
    this.publish()
  }
  actor(seat: Seat, match: string, actor: ActorId) {
    if (!this.editable(seat, match)) return
    if (this.cast[seat] !== actor) {
      this.cast[seat] = actor
      this.revise()
    }
    this.publish()
  }
  ready(seat: Seat, match: string, revision: number) {
    if (revision !== this.revision || !this.editable(seat, match)) return
    this.slots[seat].ready = true
    if (this.humans.every(s => this.slots[s].peer && this.slots[s].ready)) {
      this.phase = 'play'
      if (this.round++ && !this.fixedSeed) this.seed = (this.seed + 1) >>> 0
      this.state = this.newState()
      this.playingCast = { ...this.cast }
      this.bots = {}
      for (const seat of seatIds.slice(this.setup.humans, this.setup.seats)) {
        this.bots[seat] = createBot(Math.imul(this.seed + seat.charCodeAt(0), 2654435761), this.setup.level)
      }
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
      !player(this.state, seat).dead && this.slots[seat].accept(p, this.state.tick)
  }
  publish(batch: Event[] = [], target?: Seat) {
    const events = batch.map(event => ({ id: ++this.cursor, event }))
    const world = snapshot(this.state)
    const connected = this.humans.filter(s => this.slots[s].peer)
    const ready = this.humans.filter(s => this.slots[s].ready)
    for (const s of connected) {
      if (target && target !== s) continue
      const slot = this.slots[s]
      slot.peer!.send({ type: 'world', mode: this.mode, revision: this.revision, phase: this.phase, match: this.match, world, events,
        setup: { ...this.setup }, cast: { ...this.cast }, finalCast: this.phase === 'end' ? { ...this.playingCast } : undefined,
        graceMs: this.graceMs, departed: [...this.departed],
        connected, ready, cursor: this.cursor, ack: slot.ack, forfeit: this.forfeit, tps: this.tps, elapsed: this.elapsed })
    }
  }
  // 雙人先算當刻攻防再判斷棄權。四人將同刻逾期的席位一起交給核心淘汰。
  advance(now: number) {
    if (now >= this.expires) return false
    const expired = this.humans.filter(s => this.slots[s].deadline <= now)
    if (expired.length === this.humans.length) return false
    if (this.phase !== 'play') {
      if (expired.length && !this.forfeit && !this.departed.size) return false
      return true
    }
    this.firstStep ??= now
    this.elapsed = Math.round((now-this.firstStep)*10)/10
    const newlyExpired = expired.filter(s => !this.departed.has(s))
    // 雙人同刻已有正常勝負時，保留離席標記和結算視窗。只有混戰才把離席交給核心。
    for (const s of newlyExpired) this.departed.add(s)
    const leaving = this.setup.seats === 4 ? newlyExpired : []
    const inputs: Partial<Record<Seat, Input>> = {}
    for (const p of this.state.players) {
      if (p.dead) continue
      const bot = this.bots[p.id]
      inputs[p.id] = bot ? bot(view(this.state, p.id)) : this.slots[p.id].take(this.state.tick)
    }
    const next = step(this.state, inputs, leaving)
    this.state = next.state
    this.frames.push(next.frame)
    if (this.state.result || (this.setup.seats === 2 && expired.length)) {
      this.phase = 'end'
      if (!this.state.result && expired[0]) this.forfeit = expired[0]
      this.expires = now + (this.forfeit || this.departed.size ? 15_000 : 120_000)
      for (const slot of Object.values(this.slots)) slot.clear()
      this.bots = {}
    }
    if (this.mode === 'B' || next.events.length || leaving.length || this.phase === 'end' || this.state.tick % 3 === 0) this.publish(next.events)
    return true
  }
  dispose() {
    for (const slot of Object.values(this.slots)) {
      slot.clear()
      slot.peer?.close('released')
      slot.peer = undefined
      slot.token = ''
    }
    this.frames = []
    this.bots = {}
    this.departed.clear()
  }
}
