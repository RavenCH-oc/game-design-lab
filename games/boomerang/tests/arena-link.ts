import assert from 'node:assert/strict'
import { createState, recordReplay, replay, type DuelSeat, type Event, type Input, type Move, type Snapshot } from '../index.ts'
import { Room } from '../room.ts'
import { decode, encode, type Packet, type Response, type Update } from '../protocol.ts'
import { localView, outgoing } from '../ui/perspective.ts'
import { Presentation } from '../ui/presentation.ts'
import type { Exchange } from '../ui/exchange.ts'

export const seats = ['A','B'] as const
export const modes = ['D+','B'] as const
export type Scheme = typeof modes[number]
const conditions = ['even','jitter','stall','a25','a75','localA'] as const
export type Link = { rtt:number, kind:typeof conditions[number], from?:number, duration?:number }
export const links: Link[] = [{rtt:0,kind:'even'},
  ...[60,100,150,200].flatMap(rtt=>conditions.map(kind=>({kind,rtt})))]
export const ms = 1000/60
const right = {x:1,y:0}, side = {x:0,y:1}
export const other = (seat: DuelSeat): DuelSeat => seat==='A' ? 'B':'A'
export const cases = ['windup','blade','evade','trade','slash','kick','move'] as const
export type Exercise = typeof cases[number]
export type Trial = {mode:Scheme,link:Link,attacker:DuelSeat,exercise:Exercise,wait:number,
  hold?:boolean, motion?:'stop'|'turn'|'run'}
const defends = (test: Exercise) => test==='windup' || test==='blade' || test==='evade'

// 固定每刻的延遲值，封包間保持次序。所有時間標籤用 60Hz 幀序號，傳輸可落於幀間。
function wire(link: Link,seat: DuelSeat,up: boolean) {
  let last=-Infinity
  const a = seat==='A'
  const portion = link.kind==='a25' ? (a===up ? .25 : .75) :
    link.kind==='a75' ? (a===up ? .75 : .25) : .5
  const base = link.kind==='localA' && a ? 0 : link.rtt*portion
  const start = link.from ?? 26, end = start+(link.duration ?? 15)
  const seed = (up?733:401)+(a?0:31)
  return (time: number) => {
    let u=Math.imul(seed + time,1664525)+1013904223
    u=Math.imul(u ^ (u >>> 11),1664525)+1013904223
    const delay=base + (link.kind==='jitter'? ((u>>>0)/2**31-1)*12 : 0)
    last=Math.max(last,time+delay/ms)
    if (link.kind==='stall' && last>=start && last<end) last=end
    return last
  }
}

function client(link: Link,seat: DuelSeat,hold:boolean) {
  return {
    seat, up:wire(link,seat,true), down:wire(link,seat,false),
    requests:[] as {at:number,packet:Packet}[], arrivals:[] as {at:number,m:Update}[],
    screen:new Presentation(hold), world:undefined as Snapshot|undefined, seq:0, declined:0,
    press:-1,visible:-1,acknowledged:-1,authority:-1,telegraph:-1,flight:-1,kind:'' as Move|'',
  }
}
type Client = ReturnType<typeof client>

function transfer(packet:Packet) {
  // 依照真正 WS 收件做 JSON 往返（包括鏡射時的負零），並走協定欄位檢查。
  const parsed=decode(encode(packet))
  if (parsed?.type!=='input') throw Error('生成了不合法的連線操作')
  return parsed
}

export function runTrial({mode,link,attacker,exercise,wait,hold=false,motion='turn'}: Trial,keep=false,exchange?: Exchange) {
  const defender=other(attacker)
  const close=exercise==='slash'||exercise==='kick'
  const pair={A:client(link,'A',hold),B:client(link,'B',hold)}
  let serial=0, n=-1
  const room=new Room(0,()=>String(++serial),{mode,seed:4019})
  const events:Event[]=[], detail:object[]=[], feed: {n:number,event:Event}[]=[]
  for (const seat of seats) {
    const c=pair[seat]
    const peer={close(){},send(m: Response) {
      if (m.type!=='world' || m.phase==='lobby') return
      if (seat==='A') for (const {event} of m.events) {
        events.push(event)
        if (n<0) continue
        feed.push({n,event})
        if (event.type==='action' && (event.id==='A'||event.id==='B')) pair[event.id].authority=n
      }
      if (n>=0) c.arrivals.push({at:n===0?0:c.down(n),m})
    }}
    assert.equal(room.attach(peer,0),seat)
    room.ready(seat,room.match,room.revision)
  }
  assert.equal(room.phase,'play')
  room.state=createState(4019,exercise==='move'?'duel':'block','C150','harbor-1')
  const warm=close?24:0
  // 既有輸入而非強制改座標，讓兩人進入斬踢距離。先把踢方的鏢送往空曠方向。
  for (let k=1;k<=warm;k++) {
    if (k%2===1 || k===22) for (const seat of seats) {
      const input:Input={move:k<=21?right:undefined}
      if (k===1 && exercise==='kick' && seat===attacker) input.action={kind:'throw',dir:side}
      assert.ok(room.input(seat,transfer({type:'input',tick:k-1,seq:k,match:room.match,input:outgoing(seat,input)})))
      pair[seat].seq=k
    }
    room.advance(k*ms)
  }
  if (close) {
    const gap=room.state.players[1].pos.x-room.state.players[0].pos.x
    assert.ok(gap>.71 && gap<1.3,'近戰測距 '+gap)
  }
  n=0
  room.publish()
  const limit=exercise==='move'?94:close?60:100
  let rewind=0, biggest=0, peak=0, after=0, before=0, maxJump=0, prior=0, held=0, residual=0
  function receive(c: Client) {
    while (c.arrivals.length && c.arrivals[0]!.at<=n+1e-8) {
      const {at,m}=c.arrivals.shift()!
      const {world,events}=localView(c.seat,m)
      if (c.seat===defender) exchange?.receive(events,world.tick,at*ms)
      c.world=world
      c.screen.receive(mode,world,events,m.ack,at*ms)
      if (events.some(e=>e.type==='action'&&e.id==='A')) c.acknowledged=n
    }
  }
  function control(c: Client) {
    const world=c.world!
    const draw=()=>c.screen.draw(n*ms,world)
    const view=draw()
    const enemy=view.players[1]
    if (enemy.stance?.kind==='throw' && c.telegraph<0) c.telegraph=n
    if (enemy.blade.phase==='out' && c.flight<0) c.flight=n
    const reacting=c.seat===defender && defends(exercise)
    const cue=exercise==='blade'?c.flight:c.telegraph>=0?c.telegraph:c.flight
    const time=reacting?(cue<0?-1:cue+wait):22+(c.seat===defender?wait:0)
    const action:Move=exercise==='slash'?'slash':exercise==='kick'?(c.seat===attacker?'kick':'slash'):
      reacting?(exercise==='evade'?'dash':'slash'):'throw'
    const input:Input={}
    if (exercise==='move') {
      if (c.seat===attacker && n>=4 && n<68) {
        if (n<32 || motion==='run') input.move=side
        else if (motion==='turn') input.move={x:0,y:-1}
      }
    } else if (time===n && !world.result) {
      input.action={kind:action,dir:action==='dash'?side:right}
      c.press=n
      c.kind=action
    }
    let painted=view
    if (!world.result && n<=limit && (n%2===0||input.action)) {
      const seq=++c.seq
      if (input.action && c.seat===defender) exchange?.sent(input.action.kind,0,n*ms)
      c.screen.sent(seq,input,n*ms)
      const packet:Packet={type:'input',seq,match:room.match,tick:world.tick,input:outgoing(c.seat,input)}
      c.requests.push({at:c.up(n),packet:transfer(packet)})
      painted=draw()
    }
    const self=painted.players[0]
    if (!painted.result && c.seat===defender) exchange?.frame(self,n*ms)
    if (!painted.result && c.visible<0 && c.press>=0 && (self.stance?.kind===c.kind || (c.kind==='dash' && self.dash))) c.visible=n
    if (exercise==='move' && c.seat===attacker) {
      const y=self.pos.y, actual=room.state.players[c.seat==='A'?0:1].pos.y*(c.seat==='A'?1:-1)
      const delta=y-prior, error=Math.abs(y-actual)
      if (c.screen.held) held++
      if (n===limit) residual=error
      // 32 刻已要求反向，負位移本身是預期動作，另計超過每刻 5/60 m 的部分。
      if (n>=40 && n<=54) {
        biggest=Math.max(biggest,Math.abs(delta))
        rewind=Math.max(rewind,-delta-5/60)
        after=Math.max(after,error)
      }
      if (n<26) before=Math.max(before,error)
      peak=Math.max(peak,error)
      maxJump=Math.max(maxJump,Math.abs(delta))
      prior=y
      detail.push({n,actual,y,delta,error,latest:world.tick,lag:c.screen.lag,pending:c.screen.pending})
    }
  }
  for (n=0;n<=limit+18;n++) {
    if (n>0 && n<=limit && room.phase==='play') {
      for (const seat of seats) {
        const c=pair[seat]
        while (c.requests.length && c.requests[0]!.at<=n+1e-8) {
          if (!room.input(seat,c.requests.shift()!.packet)) c.declined++
        }
      }
      room.advance((warm+n)*ms)
    }
    for (const seat of seats) {
      const c=pair[seat]
      receive(c)
      if (n<=limit || (exercise!=='move' && (c.arrivals.length || c.visible<0))) control(c)
    }
    if (room.state.result && seats.every(id=>!!pair[id].world?.result)) break
  }
  const record=recordReplay(room.state,room.frames)
  const checked=replay(record)
  assert.deepEqual(checked.state,room.state)
  assert.deepEqual(checked.events.flat(),events)
  const a=pair[attacker],b=pair[defender]
  const when=(name:Event['type'])=>feed.find(e=>e.event.type===name)?.n??-1
  const result=room.state.result
  const victor=result?.winner===attacker?'attack':result?.winner===defender?'defend':result?'tie':'live'
  const row={ mode,rtt:link.rtt,link:link.kind,attacker,exercise,wait,
    aPress:a.press,aVisible:a.visible,aServer:a.authority,aConfirm:a.acknowledged,launch:when('launch'),
    windup:b.telegraph,blade:b.flight,bPress:b.press,bVisible:b.visible,bServer:b.authority,bConfirm:b.acknowledged,
    parry:when('parry'),push:when('push'),land:when('land'),end:when('end'),victor,
    reason:result?.reason??'',declined:a.declined+b.declined,ticks:room.state.tick,
  }
  room.dispose()
  return {row,detail,metric:{rewind,biggest,peak,before,after,maxJump},held,residual,record:keep?record:undefined}
}
