import { control } from './control.ts'
import { strict as assert } from 'node:assert'
import { createState, recordReplay, replay, snapshot, type Event, type Input, type Seat } from '../index.ts'
import { encode, type Mode, type Packet, type Response, type Update } from '../protocol.ts'
import { Room } from '../room.ts'
import { Diagnostics } from '../ui/diagnostics.ts'
import { localView, outgoing } from '../ui/perspective.ts'
import { Presentation } from '../ui/presentation.ts'

const start = performance.now()
const stepMs = 1000/60
const profiles = [
  { rtt:0 }, { rtt:60 }, { rtt:100 }, { rtt:150 }, { rtt:200 },
  { rtt:150, burst:true }, { rtt:200, burst:true, reserve:true },
]
type Profile = { rtt: number, burst?: boolean, reserve?: boolean }

// 依方向、送出刻和固定種子產生抖動。增加傳輸頻率不改變同刻的網路樣本。
function channel<T>(profile: Profile, salt: number, receive: (value: T, at: number) => void) {
  const queue: { due: number, value: T }[] = []
  return {
    send(value: T, n: number) {
      let seed = Math.imul(n+salt+(profile.reserve ? 971 : 731), 2654435761)
      seed = Math.imul(seed ^ seed >>> 16,2246822519)
      const jitter = profile.burst ? (seed>>>0)/2**32*32-16 : 0
      let due = Math.max(queue.at(-1)?.due ?? 0,n*stepMs+profile.rtt/2+jitter)
      if (profile.burst && due >= 2000 && due < 2250) due = 2250
      queue.push({ due, value })
    },
    drain(at: number) {
      while (queue.length && queue[0]!.due <= at+1e-6) {
        const item = queue.shift()!
        receive(item.value,item.due)
      }
    },
  }
}

function run(room: Room, profile: Profile, mode: Mode, side: Seat) {
  let n = 0, active = false
  const clients = (['A','B'] as const).map(seat => {
    const display = new Presentation(), stats = new Diagnostics(mode)
    let world = snapshot(createState(42)), seq = 0, done = false, cursor = 0
    const events: Event[] = []
    const down = channel<Update>(profile,53,(m,now) => {
      const local = localView(seat,m)
      world = local.world
      for (const e of m.events) {
        assert.equal(e.id,++cursor)
        events.push(e.event)
      }
      done = m.phase === 'end'
      const error = display.receive(mode,world,local.events,m.ack,now,done)
      if (!done) {
        stats.packet(world.tick,now,m.elapsed,error)
        stats.bytes(0,Buffer.byteLength(encode(m)))
      }
    })
    const up = channel<Packet>(profile,11,p => {
      if (room.phase === 'play') assert.ok(room.input(seat,p))
    })
    const peer = { close() {}, send(m: Response) {
      if (active && m.type === 'world') down.send(m,n)
    } }
    assert.equal(room.attach(peer,0,room.slots[seat].token || undefined),seat)
    function submit(input: Input) {
      const packet: Packet = { type:'input', seq:++seq, match:room.match, tick:world.tick, input:outgoing(seat,input) }
      stats.bytes(Buffer.byteLength(encode(packet)),0)
      stats.sent(input,n*stepMs)
      display.sent(seq,input,n*stepMs)
      up.send(packet,n)
    }
    return {
      seat, events, stats, peer,
      before() {
        down.drain(n*stepMs)
        if (!done && n >= 8 && n%2 === 0 && n < 510) {
          const t = n-30
          const y = t >= 0 && t%120 < 100 ? (Math.floor(t/120)%2 ? -0.45 : 0.45) : 0
          const input = { move:{ x:0,y:seat===side ? y : -y }, aim:{ x:1,y:0 } }
          submit(input)
          if (n === 90) submit({ ...input, action:{ kind:'slash',dir:input.aim } })
        }
        if (n === 510) submit({ action:{ kind:'dash',dir:{ x:-1,y:0 } } })
        up.drain(n*stepMs)
      },
      after() {
        const now = n*stepMs
        down.drain(now)
        const view = display.draw(now,world)
        if (!done) stats.frame(view.players[0].pos,now,display.lag)
        else assert.deepEqual(view,world)
        return done
      },
    }
  })
  room.select('A',room.match,mode)
  room.ready('A',room.match,room.revision)
  active = true
  room.ready('B',room.match,room.revision)
  for (n=0; n<600; n++) {
    for (const c of clients) c.before()
    room.advance(n*stepMs)
    if (clients.map(c => c.after()).every(Boolean)) break
  }
  assert.equal(room.state.result?.reason,'double')
  const record = recordReplay(room.state,room.frames)
  const offline = replay(record)
  assert.deepEqual(offline.state,room.state)
  for (const c of clients) assert.deepEqual(c.events,offline.events.flat())
  const values = clients.find(c => c.seat===side)!.stats.values(n*stepMs)
  console.log(JSON.stringify({ ...profile,mode,side,tick:room.state.tick,...values },
    (_,v) => typeof v === 'number' ? Math.round(v*100)/100 : v))
  active = false
  // 同一房間及席位換局，替換兩個合成端點。
  for (const c of clients) room.detach(c.seat,c.peer,0)
  return { record,events:offline.events,result:offline.state.result }
}

for (const profile of profiles as Profile[]) {
  if (!!profile.reserve !== process.argv.includes('--reserve')) continue
  let serial = 0
  const room = new Room(0,() => (++serial).toString().padStart(32,'0'), control)
  for (const side of ['A','B'] as const) {
    let reference: ReturnType<typeof run> | undefined
    for (const mode of ['A','B','C','D'] as const) {
      const result = run(room,profile,mode,side)
      reference ??= result
      assert.deepEqual(result,reference)
    }
  }
  room.dispose()
}
console.log('rooms',process.argv.includes('--reserve') ? 1 : profiles.length-1,'ms',performance.now()-start)
