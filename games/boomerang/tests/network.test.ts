import { control } from './control.ts'
import { expect, it } from 'vitest'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { decode, encode, version, type Packet, type Request, type Response, type Update } from '../protocol.ts'
import { Room, type Peer } from '../room.ts'
import { network } from '../server.ts'
import { localView, outgoing } from '../ui/perspective.ts'

const right = { x: 1, y: 0 }
function pair() {
  let serial = 0
  const room = new Room(0, () => String(++serial), control)
  const messages: Update[] = []
  const a = { send(m: Response) { if (m.type === 'world') messages.push(m) }, close() {} }
  const b = { send() {}, close() {} }
  room.attach(a, 0)
  room.attach(b, 0)
  room.ready('A', room.match, room.revision)
  room.ready('B', room.match, room.revision)
  const packet: Packet = { type: 'input', match: room.match, seq: 1, tick: 0, input: { move: right } }
  return { room, a, b, messages, packet }
}

it('訊息拒絕偽席、多餘欄位、非法方向與數值', () => {
  const { packet } = pair()
  expect(decode(encode(packet))).toMatchObject(packet)
  for (const bad of [{ seat:'B' }, { v:1 }, { v:2 }, { seq:1.2 }, { input:{ action:{ kind:'dash', dir:{ x:0,y:0 } } } },
    { input:{ move:{ x:2,y:0 } } }, { input:{ aim:{ x:null,y:1 } } }, { input:{ B:{} } }]) {
    expect(decode(JSON.stringify({ v:version,...packet,...bad }))).toBeNull()
  }
  expect(decode(encode(packet).replace('"x":1','"x":1e999'))).toBeNull()
})
it('只收下一刻，單次招式不重發，移動九刻逾時，拒絕積壓與過期', () => {
  const { room, packet } = pair()
  expect(room.input('A',{ ...packet, tick:1 })).toBe(false)
  expect(room.input('A',packet)).toBe(true)
  expect(room.input('A',packet)).toBe(false)
  for (let i=2; i<=6; i++) {
    expect(room.input('B',{ ...packet, seq:i, input:{ action:{ kind:'slash', dir:right } } })).toBe(i<=5)
  }
  for (let i=0; i<31; i++) room.advance(i)
  expect(room.frames.filter(f => f.A.move)).toHaveLength(9)
  expect(room.frames.filter(f => f.B.action)).toHaveLength(4)
  expect(room.input('A',{ ...packet, seq:2 })).toBe(false)
})
it('雙席同刻墜落，終局只送一次，再戰拒絕舊包', () => {
  const { room, packet, messages } = pair()
  for (const seat of ['A','B'] as const) room.input(seat, { ...packet, input:{
    action:{ kind:'dash', dir:{ x:seat==='A' ? -1 : 1, y:0 } } } })
  for (let i=0; i<60; i++) room.advance(i)
  expect(room.state.result?.reason).toBe('double')
  expect(room.frames).toHaveLength(12)
  expect(messages.flatMap(m => m.events).filter(e => e.event.type==='end')).toHaveLength(1)
  room.ready('A',packet.match, room.revision)
  expect(room.phase).toBe('end')
  room.ready('B',packet.match, room.revision)
  expect(room.phase).toBe('play')
  expect(room.input('A',packet)).toBe(false)
  expect(room.frames).toHaveLength(0)
})
it('B 視角、瞄準與結算互換，原訊息不變', () => {
  const { room, packet, messages } = pair()
  const input = outgoing('B',{ action:{ kind:'dash', dir:{ x:-1,y:0 } } })
  expect(input.action?.dir.x).toBe(1)
  room.input('B',{ ...packet,input })
  for (let i=0; i<12; i++) room.advance(i)
  const m = messages.at(-1)!
  const view = localView('B',m)
  expect(view.world.players[0].pos.x).toBeLessThan(-9)
  expect(view.world.result?.winner).toBe('B')
  expect(m.world.result?.winner).toBe('A')
})
it('輪替重連憑證，舊連線無效，10 秒邊界棄權不寫核心死因', () => {
  const { room, a, packet } = pair()
  const old = room.slots.A.token
  const replacement: Peer = { send() {}, close() {} }
  expect(room.attach(replacement,1,old)).toBe('A')
  room.detach('A',a,1)
  expect(room.slots.A.peer).toBe(replacement)
  expect(room.attach(a,1,old)).toBeUndefined()
  room.input('A',packet)
  room.detach('A',replacement,2)
  room.advance(3)
  expect(room.frames[0]?.A).toEqual({})
  expect(room.attach(a,10001,room.slots.A.token)).toBe('A')
  room.detach('A',a,10002)
  expect(room.attach(a,20002,room.slots.A.token)).toBeUndefined()
  room.advance(20002)
  expect(room.forfeit).toBe('A')
  expect(room.state.result).toBeNull()
  expect(room.advance(35002)).toBe(false)
})
it('正常淘汰優先於逾時，雙方離線釋放', () => {
  const { room,a,b } = pair()
  room.detach('A',a,0)
  room.state.tick = 1799
  room.advance(10000)
  expect(room.state.result?.reason).toBe('double')
  expect(room.forfeit).toBeNull()
  room.detach('B',b,10001)
  expect(room.advance(20001)).toBe(false)
  room.dispose()
  expect(room.slots.A.token).toBe('')
  expect(room.frames).toHaveLength(0)
})

it.each(['D','D+'] as const)('%s 真 WS 雙端、隔房、拒絕錯密碼與過大封包、重連回補與釋放', async mode => {
  const server = createServer()
  const password = crypto.randomUUID()
  const service = network(server,password,{ initialMode: control.mode })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw Error()
  const url = 'ws://127.0.0.1:' + addr.port + '/.proxy/socket'
  async function client(room?: string, token?: string) {
    const ws = new WebSocket(url)
    const messages: Response[] = []
    ws.on('message',data => messages.push(JSON.parse(data.toString())))
    await once(ws,'open')
    const send = (m: Request) => ws.send(encode(m))
    send({ type:'enter', password, room, token })
    await expect.poll(() => messages[0]?.type).toBe('seat')
    await expect.poll(() => messages[1]?.type).toBe('world')
    const seat = messages[0]!
    if (seat.type !== 'seat') throw Error()
    const latest = () => messages.filter((m): m is Update => m.type === 'world').at(-1)
    return { ws, seat, messages, send, latest }
  }
  try {
    for (const raw of [encode({ type:'enter', password:'' }), 'x'.repeat(1025)]) {
      const denied = new WebSocket(url)
      await once(denied,'open')
      denied.send(raw)
      await once(denied,'close')
    }
    const flood = new WebSocket(url)
    await once(flood,'open')
    flood.send(encode({ type:'enter',password }))
    await once(flood,'message')
    const closed = once(flood,'close')
    for (let i=0; i<10; i++) flood.send(encode({ type:'ping', at:i }))
    await closed
    const waiting = [...service.rooms.values()][0]!
    waiting.expires = 0
    await expect.poll(() => service.rooms.size).toBe(0)
    const a = await client(), b = await client(a.seat.room), isolated = await client()
    expect(b.seat.seat).toBe('B')
    expect(isolated.latest()?.connected).toEqual(['A'])
    a.send({ type:'select',match:a.latest()!.match,mode })
    await expect.poll(() => b.latest()?.mode).toBe(mode)
    await expect.poll(() => a.latest()?.revision).toBe(1)
    for (const c of [a,b]) c.send({ type:'ready', match:c.latest()!.match, revision:c.latest()!.revision })
    await expect.poll(() => b.latest()?.phase).toBe('play')
    const match = b.latest()!.match
    await expect.poll(() => a.latest()?.match).toBe(match)
    a.send({ type:'input', match, tick:b.latest()!.world.tick, seq:1, input:{ move:right } })
    b.send({ type:'input', match, tick:b.latest()!.world.tick, seq:1, input:{ move:{ x:-1,y:0 } } })
    await expect.poll(() => a.latest()?.ack).toBe(1)
    await expect.poll(() => b.latest()?.ack).toBe(1)
    const players = b.latest()!.world.players
    expect(players[0].pos.x).toBeGreaterThan(-6.5)
    expect(players[1].pos.x).toBeLessThan(6.5)
    expect(isolated.latest()?.world.tick).toBe(0)
    b.ws.terminate()
    await expect.poll(() => a.latest()?.connected).toEqual(['A'])
    const back = await client(a.seat.room,b.seat.token)
    expect(back.seat.seat).toBe('B')
    expect(back.latest()?.mode).toBe(mode)
    expect(back.latest()?.ack).toBe(1)
    expect(back.latest()?.world.tick).toBeGreaterThan(0)
    back.send({ type:'ping',at:42 })
    await expect.poll(() => back.messages.some(m => m.type === 'pong')).toBe(true)
    expect(JSON.stringify(a.messages)).not.toMatch(/"(seed|pending|paths|frames|replay)"/)
    expect(JSON.stringify(a.messages)).not.toContain(back.seat.token)
    const room = service.rooms.get(a.seat.room)!
    a.send({ type:'input',match,seq:2,tick:a.latest()!.world.tick,
      input:{ action:{ kind:'dash',dir:{x:-1,y:0} } } })
    // 前段已往場內走，衝刺落地可能被修回岸上。等落地後繼續向外走。
    await expect.poll(() => a.latest()?.ack).toBe(2)
    await expect.poll(() => !a.latest()?.world.players[0].dash).toBe(true)
    a.send({type:'input',match,seq:3,tick:a.latest()!.world.tick,input:{move:{x:-1,y:0}}})
    await expect.poll(() => back.latest()?.phase).toBe('end')
    const other = mode === 'D' ? 'D+' : 'D'
    back.send({ type:'ready',match,revision:back.latest()!.revision })
    await expect.poll(() => a.latest()?.ready).toEqual(['B'])
    a.send({ type:'select',match,mode:other })
    await expect.poll(() => back.latest()?.mode).toBe(other)
    expect(back.latest()?.ready).toEqual([])
    for (const c of [a,back]) c.send({ type:'ready',match,revision:back.latest()!.revision })
    await expect.poll(() => back.latest()?.phase).toBe('play')
    expect(back.latest()?.match).not.toBe(match)
    expect(back.latest()?.ack).toBe(0)
    expect(back.latest()?.world.result).toBeNull()
    a.ws.terminate()
    back.ws.terminate()
    await expect.poll(() => room.slots.B.peer).toBeUndefined()
    room.slots.A.deadline = room.slots.B.deadline = 0
    await expect.poll(() => service.rooms.size).toBe(1)
    expect(room.frames).toHaveLength(0)
  } finally {
    service.stop()
    server.close()
    await once(server,'close')
  }
},10000)
