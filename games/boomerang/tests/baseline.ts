import { control } from './control.ts'
import { strict as assert } from 'node:assert'
import { createState, recordReplay, replay, snapshot, step, type Event, type Seat } from '../index.ts'
import type { Packet, Response, Update } from '../protocol.ts'
import { Room } from '../room.ts'

// 只供合成對照。雙向各一條 FIFO，停頓期間累積、解除後依序排空。
function trial(rtt: number, pause: boolean) {
  let seed = 731, time = 0, ids = 0, backlog = 0
  function pipe<T>(receive: (value: T) => void) {
    const queue: { due: number, value: T }[] = []
    return {
      put(value: T) {
        seed = (Math.imul(seed,1664525) + 1013904223) >>> 0
        const delay = rtt ? rtt / 2 + (seed / 2**32 - 0.5) * 24 : 0
        const due = Math.max(queue.at(-1)?.due ?? 0,time + delay)
        queue.push({ due, value })
        backlog = Math.max(backlog,queue.length)
      },
      drain() {
        if (pause && time >= 1000 && time < 1250) return
        while (queue.length && queue[0]!.due <= time) receive(queue.shift()!.value)
      },
    }
  }
  const room = new Room(0, () => String(++ids), control)
  const client = (seat: Seat) => {
    let seq = 0, tick = 0, cursor = 0, sent = 0, received = 0
    const updates: Update[] = []
    const down = pipe<Update>(m => {
      assert.ok(m.world.tick >= tick)
      for (const e of m.events) assert.equal(e.id,++cursor)
      tick = m.world.tick
      received++
      updates.push(m)
    })
    const up = pipe<Packet>(p => { assert.ok(room.input(seat,p)) })
    room.attach({ close() {}, send(m: Response) {
      if (m.type === 'world' && m.phase !== 'lobby') down.put(m)
    } },0)
    return {
      updates,
      run(n: number) {
        down.drain()
        if (n < 180 && n % 2 === 0) {
          const dir = { x:seat === 'A' ? 1 : -1,y:0 }
          const move = { x:0, y:n < 40 ? -0.5 : n < 80 ? 0.5 : 0 }
          up.put({ type:'input', match:room.match, tick, seq:++seq, input:{ move } })
          sent++
          if (n === 64 || n === 110 || (n === 160 && seat === 'A')) {
            up.put({ type:'input', match:room.match, tick, seq:++seq,
              input:{ move, action:n===160 ? { kind:'dash',dir:{x:-1,y:0} } :
                { kind:n===64 ? 'throw':'kick', dir } } })
          }
        }
        up.drain()
      },
      stats: () => ({ sent,received,cursor }),
      flush: down.drain,
    }
  }
  const a = client('A'), b = client('B')
  room.ready('A',room.match, room.revision)
  room.ready('B',room.match, room.revision)
  const events: Event[][] = []
  let offline = createState(42)
  for (let n=0; n<230 && !room.state.result; n++) {
    time = n * 1000 / 60
    a.run(n)
    b.run(n)
    room.advance(time)
    const next = step(offline,room.frames.at(-1))
    offline = next.state
    assert.deepEqual(snapshot(room.state),snapshot(offline))
    events.push(next.events)
    a.flush()
    b.flush()
  }
  time += 500
  a.flush()
  b.flush()
  const run = replay(recordReplay(room.state,room.frames))
  assert.deepEqual(run,{ state:room.state,events })
  assert.equal(run.state.result?.winner,'B')
  for (const c of [a,b]) {
    assert.deepEqual(c.updates.flatMap(m => m.events.map(e => e.event)),events.flat())
    assert.deepEqual(c.updates.at(-1)?.world,snapshot(offline))
    assert.equal(c.stats().cursor,room.cursor)
  }
  const seconds = room.frames.length / 60
  console.log({ rtt,pause,backlog,tick:offline.tick,winner:offline.result?.winner,
    moveHz:a.stats().sent / seconds, snapshotHz:(a.stats().received - 1) / seconds, events:room.cursor })
  room.dispose()
}
const start = performance.now()
trial(0,false)
for (const rtt of [60,100,150,200]) trial(rtt,true)
console.log('5 房耗時 ms',performance.now()-start)
