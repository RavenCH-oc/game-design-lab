import { control as fixedRoom } from './control.ts'
import assert from 'node:assert/strict'
import { recordReplay, replay, type DuelSeat, type Input, type Seat, type Snapshot } from '../index.ts'
import type { Response, Update } from '../protocol.ts'
import { Room } from '../room.ts'
import { localView, outgoing } from '../ui/perspective.ts'
import { Presentation } from '../ui/presentation.ts'
import { rates } from './straight.ts'

const dt = 1000/60
const modes = ['D','D+'] as const
const seats = ['A','B'] as const
const profiles = [
  { rtt:0 }, { rtt:60 }, { rtt:150 }, { rtt:100, jitter:12 },
  { rtt:150, jitter:16, stall:true }, { rtt:200, jitter:19, stall:true, reserve:true },
]
type Link = { rtt:number, jitter?:number, stall?:boolean, reserve?:boolean }
type Transmission = { at:number, seq:number, input:Input }
type Delivery = { at:number, m:Update }

function channel(link: Link, seed: number) {
  let last = 0
  return (time: number) => {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0
    last = Math.max(last,time+link.rtt/2+(seed/2**31-1)*(link.jitter ?? 0))
    if (link.stall && last >= 500 && last < 750) last = 750
    return last
  }
}

// 同一房間換局。先用權威房間產生送達時間線，再以不同繪製頻率與相位讀取。
function authority(room: Room, mode: typeof modes[number], link: Link) {
  let time = 0, active = false
  const seed = link.reserve ? 971 : 731
  const up = channel(link,seed), down = channel(link,seed+1)
  const deliveries: Record<DuelSeat,Delivery[]> = { A:[],B:[] }
  const sent: Transmission[] = []
  const clients = seats.map(seat => {
    const peer = { close() {},send(m: Response) {
      if (active && m.type === 'world') {
        const at = time === 0 ? 0 : seat === 'A' ? down(time) : deliveries.A.at(-1)!.at
        deliveries[seat].push({ at,m })
      }
    } }
    assert.equal(room.attach(peer,0,room.slots[seat].token || undefined),seat)
    return peer
  })
  room.select('A',room.match,mode)
  room.ready('A',room.match,room.revision)
  active = true
  room.ready('B',room.match,room.revision)
  const queue: Transmission[] = []
  for (let n=1;n<=260 && room.phase==='play';n++) {
    time = n*1000/60
    if (n>=3 && n%2===1) {
      // 滿速直走、放手、反向走、快速轉向、空地衝刺，最後同時朝外走出場。
      const input: Input = n < 63 ? { move:{x:0,y:1} } : n < 87 ? {} :
        n < 125 ? { move:{x:0,y:-1} } : n < 145 ? { move:{x:0,y:1} } :
        n === 147 ? {action:{kind:'dash',dir:{x:0,y:-1}}} :
        n < 183 ? {} : {move:{x:-1,y:0}}
      const tx = { at:time,seq:sent.length+1,input }
      sent.push(tx)
      queue.push({ ...tx,at:up(time) })
    }
    while (queue.length && queue[0]!.at<=time) {
      const tx = queue.shift()!
      for (const seat of seats) {
        const tick = deliveries[seat].filter(d=>d.at<=time).at(-1)?.m.world.tick ?? 0
        assert.ok(room.input(seat,{type:'input',match:room.match,seq:tx.seq,tick,input:outgoing(seat,tx.input)}))
      }
    }
    room.advance(time)
  }
  const record = recordReplay(room.state,room.frames), run = replay(record)
  assert.equal(room.state.result?.reason,'double')
  assert.deepEqual(run.state,room.state)
  for (const seat of seats) {
    assert.deepEqual(deliveries[seat].flatMap(d=>d.m.events.map(e=>e.event)),run.events.flat())
  }
  active = false
  seats.forEach((seat,i)=>room.detach(seat,clients[i]!,time))
  return { sent,deliveries,record,events:run.events,result:run.state.result }
}

function measure(sent: Transmission[], deliveries: Delivery[], seat: Seat, fps: number, phase: number) {
  const screens = modes.map(()=>new Presentation())
  const counters = modes.map(()=>({
    y:0, back:0, peak:0, total:0, still:0, speed:[] as number[], raw:[] as number[], applied:0,
    start:NaN, stop:0, travel:0, firstTurn:NaN, low:Infinity, turn:NaN, landing:NaN,
  }))
  let a=0, b=0, frame=0, last=0
  let world: Snapshot | undefined, target=0
  const start = 50, stop = 1050, turn = 125*1000/60
  while (b<deliveries.length) {
    const draw = (frame+phase)*1000/fps
    const at = Math.min(deliveries[b]!.at,sent[a]?.at ?? Infinity,draw)
    if (at===deliveries[b]!.at) {
      const m = deliveries[b++]!.m
      const local = localView(seat,m)
      world = local.world
      if (local.events.some(e=>e.type==='land' && e.id==='A')) target = world.players[0].pos.y
      screens.forEach((s,i)=>s.receive(modes[i]!,local.world,local.events,m.ack,at))
    } else if (at===sent[a]?.at) {
      const tx = sent[a++]!
      screens.forEach(s=>s.sent(tx.seq,tx.input,at))
    } else {
      frame++
      if (!world) continue
      const views = screens.map(s=>s.draw(at,world!))
      assert.deepEqual(views[0]!.players[1],views[1]!.players[1])
      views.forEach((view,i)=>{
        const c = counters[i]!, y = view.players[0].pos.y, dy = (y-c.y)*1000
        if (at>300 && at<=1000) {
          c.speed.push(dy/(at-last))
          if (Math.abs(dy)<=1) c.still++
          if (dy < -1) {
            c.back++
            c.total -= dy
            c.peak = Math.max(c.peak,-dy)
          }
        }
        if (at>=start && y>0.001 && isNaN(c.start)) c.start = at-start
        if (at<stop) c.stop = y
        else if (at<87*dt) c.travel = Math.max(c.travel,(y-c.stop)*1000)
        if (at>=turn && at<147*dt) {
          if (dy>1 && isNaN(c.firstTurn)) c.firstTurn = at-turn
          c.low = Math.min(c.low,c.y,y)
          if (y-c.low>=0.05 && isNaN(c.turn)) c.turn = at-turn
        }
        if (at>=2900 && isNaN(c.landing)) c.landing = Math.abs(y-target)*1000
        c.y = y
      })
      last = at
      continue
    }
    if (at>300 && at<=1000) screens.forEach((s,i)=>{
      if (s.correction) {
        counters[i]!.raw.push(s.correction.raw*1000)
        counters[i]!.applied += s.correction.applied*1000
      }
    })
  }
  return counters.map((c,i)=>{
    const { y,speed,raw,stop,low,...values } = c
    const mean = speed.reduce((s,v)=>s+v,0)/speed.length
    const sd = Math.sqrt(speed.reduce((s,v)=>s+(v-mean)**2,0)/speed.length)
    const raw95 = raw.sort((a,b)=>a-b)[Math.ceil(raw.length*0.95)-1]
    assert.ok([c.start,c.turn,c.landing,raw95].every(Number.isFinite))
    return { mode:modes[i],frames:speed.length,sd,raw95,...values }
  })
}

const started = performance.now()
let rooms = 0
for (const link of profiles as Link[]) {
  if (!!link.reserve !== process.argv.includes('--reserve')) continue
  let id = 0
  const room = new Room(0,()=>String(++id), fixedRoom)
  rooms++
  const control = authority(room,'D',link), candidate = authority(room,'D+',link)
  for (const field of ['record','events','result','sent'] as const) assert.deepEqual(candidate[field],control[field])
  for (const seat of seats) {
    const trace = control.deliveries[seat]
    const comparable = ({at,m}:Delivery)=>[at,m.world,m.events,m.ack]
    assert.deepEqual(trace.map(comparable),candidate.deliveries[seat].map(comparable))
    for (const fps of rates) for (const phase of [0,0.37,0.81]) {
      const pair = measure(control.sent,trace,seat,fps,phase)
      console.log(JSON.stringify({ ...link,seat,fps,phase,pair },(_,v)=>typeof v==='number'?+v.toFixed(4):v))
    }
  }
  room.dispose()
}
console.error('rooms',rooms,'ms',performance.now()-started)
