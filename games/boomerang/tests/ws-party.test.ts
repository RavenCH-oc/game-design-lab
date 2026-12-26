import { expect, it } from 'vitest'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { type Seat, recordReplay, replay } from '../index.ts'
import { encode, leaveCode, type Request, type Setup, type Update, type Response } from '../protocol.ts'
import { type ActorId, seatIds } from '../roster.ts'
import { network } from '../server.ts'
import { outgoing } from '../ui/perspective.ts'

const spec: Setup = { seats:4,humans:4,level:'easy',mapId:'aurora-1' }
type Ticket = Extract<Response,{type:'seat'}>
async function waitFor(check: () => boolean, reason: string) {
  const start = performance.now()
  while (!check()) {
    if (performance.now() - start > 4000) throw Error(reason)
    await delay(8)
  }
}
async function fixture() {
  const server = createServer()
  const password = crypto.randomUUID()
  const service = network(server,password,{ graceMs:30000 })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('無本機連接埠')
  const ws = 'ws://127.0.0.1:'+address.port
  const clients = new Set<WebSocket>()
  async function open(setup?: Setup, actor?: ActorId, room?: string, token?: string, denied = false) {
    const s = new WebSocket(ws + (room ? '/.proxy/socket' : '/socket'))
    clients.add(s)
    const updates: Update[] = []
    let ticket: Ticket | undefined
    s.on('message',raw => {
      const m = JSON.parse(raw.toString()) as Response
      if (m.type === 'seat') ticket = m
      if (m.type === 'world') updates.push(m)
    })
    await once(s,'open')
    const send = (message: Request) => s.send(encode(message))
    send({type:'enter',password,actor,setup,room,token})
    if (denied) {
      await once(s,'close')
      expect(ticket).toBeUndefined()
      expect(updates).toEqual([])
      return
    }
    await waitFor(()=>!!ticket && !!updates.length, '等待自己的席位和第一個公開狀態')
    const latest = () => updates.at(-1)!
    const ready = () => send({ type:'ready',match:latest().match,revision:latest().revision })
    const leave = () => send({ type:'leave',match:latest().match })
    const action = (dir: number, seq = 1) => send({
      type:'input',seq,match:latest().match,tick:latest().world.tick,
      input:outgoing(ticket!.seat,{action:{kind:'dash',dir:{x:dir,y:0}}}),
    })
    return { s, send, ticket:ticket!, latest, ready, action, leave, updates }
  }
  async function party(setup?: Setup) {
    const a = (await open(setup,'ember'))!
    const team = [a]
    for (let i=1; i<(setup?.humans ?? 2); i++) {
      team.push((await open(undefined, i%2 ? 'bolt' : 'pip',a.ticket.room))!)
    }
    await waitFor(()=>team.every(x=>x.latest().connected.length === team.length),'全部到齊')
    return team
  }
  async function stop() {
    for (const c of clients) c.terminate()
    service.stop()
    service.stop()
    const closed = once(server,'close')
    server.close()
    await closed
    expect(service.rooms.size).toBe(0)
    expect(server.listenerCount('upgrade')).toBe(0)
  }
  return { open, party, stop, service }
}

it('真 WS 房主先準備後新席帶入不同造型，撤銷舊確認並拒絕過期的準備', async () => {
  const { open, stop } = await fixture()
  try {
    const a = (await open(undefined,'bolt'))!
    const { revision, match } = a.latest()
    a.ready()
    await waitFor(()=>a.latest().ready.includes('A'),'房主提前確認')
    const b = (await open(undefined,'ember',a.ticket.room))!
    await waitFor(()=>a.latest().connected.length===2,'等待新席帶入選角')
    for (const peer of [a,b]) {
      expect(peer.latest()).toMatchObject({ revision:revision+1,ready:[],cast:{A:'bolt',B:'ember'} })
    }
    const before = a.updates.length
    a.send({ type:'ready',match,revision })
    a.send({ type:'sync',match })
    await waitFor(()=>a.updates.length > before,'核對過時的準備沒有生效')
    expect(a.latest().ready).toEqual([])
    b.ready()
    await waitFor(()=>a.latest().ready.includes('B') || a.latest().phase==='play','新席確認更新後的方案')
    expect(a.latest()).toMatchObject({ phase:'lobby',ready:['B'] })
    a.ready()
    await waitFor(()=>b.latest().phase==='play','房主重新確認後開局')
  } finally { await stop() }
})

it('真 WS 預設 D+ 兩席與四席隔房，換角、保席、旁觀、離席、重賽、不同地圖和回放', async () => {
  const { open, party, stop, service } = await fixture()
  try {
    const duel = await party(), group = await party(spec)
    const a = duel[0]!, b = duel[1]!, host = group[0]!, d = group[3]!
    const first = service.rooms.get(a.ticket.room)!, second = service.rooms.get(host.ticket.room)!
    expect(group.map(c=>c.ticket.seat)).toEqual(seatIds)
    expect([host.latest().mode,host.latest().graceMs,a.latest().mode]).toEqual(['D+',30000,'D+'])
    expect([host.latest().world.mapId,b.latest().world.mapId]).toEqual(['aurora-1','harbor-1'])
    expect(group.every(c=>c.latest().revision===2 && c.latest().cast.C==='pip' && c.latest().cast.D==='bolt')).toBe(true)
    host.send({ type:'map',mapId:'kiln-1',match:host.latest().match })
    d.send({ type:'actor',actor:'pip',match:d.latest().match })
    a.send({ type:'select',mode:'B',match:a.latest().match })
    await waitFor(()=>group.every(x=>x.latest().revision===4) && duel.every(x=>x.latest().mode==='B'),'同步房間方案')
    expect(group.every(c=>c.latest().cast.D==='pip' && c.latest().world.mapId==='kiln-1')).toBe(true)
    expect(b.latest().world.mapId).toBe('harbor-1')
    for (const c of [...duel,...group]) c.ready()
    await waitFor(()=>[...duel,...group].every(c=>c.latest().phase==='play'),'兩房開始')
    const previous = first.state.seed
    const before = d.latest().world.tick
    d.s.terminate()
    await waitFor(()=>host.latest().connected.length===3 && host.latest().world.tick>before,'斷線不暫停')
    await open(undefined,undefined,d.ticket.room,undefined,true)
    const back = (await open(undefined,undefined,d.ticket.room,d.ticket.token))!
    expect(back.ticket.seat).toBe('D')
    expect(back.ticket.token).not.toBe(d.ticket.token)
    expect(back.updates[0]).toMatchObject({ mode:'D+',events:[],cast:{D:'pip'},world:{mapId:'kiln-1'} })
    await open(undefined,undefined,d.ticket.room,d.ticket.token,true)
    group[3] = back
    back.action(-1)
    a.action(-1)
    await waitFor(()=>!!back.latest().world.players[3]?.dead && b.latest().phase==='end','分別淘汰')
    expect(back.latest().phase).toBe('play')
    expect(b.latest().world.result?.winner).toBe('B')
    expect(replay(recordReplay(first.state,first.frames)).state).toEqual(first.state)
    back.action(1,2)
    const tick = back.latest().world.tick
    await waitFor(()=>back.latest().world.tick>tick+3,'跟看即時場況')
    expect(back.latest().ack).toBe(1)
    for (const c of duel) c.ready()
    await waitFor(()=>a.latest().phase==='play','新局')
    expect(first.state.seed).toBe((previous+1)>>>0)
    expect(a.latest().ack).toBe(0)
    group[1]!.leave()
    await waitFor(()=>host.latest().departed.includes('B'),'逐席離開')
    expect(host.latest().phase).toBe('play')
    group[2]!.leave()
    await waitFor(()=>host.latest().phase==='end','僅餘一席')
    expect(host.latest().world.result?.winner).toBe('A')
    expect(replay(recordReplay(second.state,second.frames)).state).toEqual(second.state)
    expect(JSON.stringify(host.updates)).not.toContain(back.ticket.token)
    expect(JSON.stringify(back.updates)).not.toMatch(/"(seed|pending|password|queue|token|paths|frames)":/)
    for (const c of [host,back,...duel]) c.leave()
    await waitFor(()=>service.rooms.size===0,'主動離席應釋放所有房間')
    expect(first.frames).toHaveLength(0)
    expect(second.frames).toHaveLength(0)
  } finally { await stop() }
},15000)

it.each([1,2,3] as const)('真 WS %i 真人混戰與補齊的電腦共用動作，全部輸入可回放',async humans => {
  const { party, stop, service } = await fixture()
  try {
    const group = await party({...spec,humans})
    const a = group[0]!, room = service.rooms.get(a.ticket.room)!
    for (const c of group) c.ready()
    await waitFor(()=>group.every(x=>x.latest().phase==='play'),'混合房開局')
    for (const c of group) c.send({type:'input',match:c.latest().match,seq:1,tick:c.latest().world.tick,
      input:outgoing(c.ticket.seat,{ action:{kind:'throw',dir:{x:1,y:0}} })})
    await waitFor(()=>a.latest().world.tick>=27,'真人出手與電腦反應')
    for (const c of group) {
      expect(c.latest().ack).toBe(1)
      expect(c.updates.some(m=>m.events.some(e=>e.event.type==='launch' && e.event.id===c.ticket.seat))).toBe(true)
    }
    const occupied = (s: Seat) => room.frames.some(f=>f[s]?.action || f[s]?.move)
    for (const seat of seatIds.slice(humans)) expect(occupied(seat)).toBe(true)
    const record = recordReplay(room.state,room.frames)
    const run = replay(record)
    expect(run.state).toEqual(room.state)
    expect(a.updates.flatMap(m=>m.events.map(e=>e.event))).toEqual(run.events.slice(0,a.latest().world.tick).flat())
    expect(a.latest().connected.length).toBe(humans)
  } finally { await stop() }
},10000)

it('以已連線端模擬傳送佇列超過上限，只斷慢端，對手仍可繼續', async () => {
  const { party, stop, service } = await fixture()
  try {
    const group = await party()
    for (const c of group) c.ready()
    await waitFor(()=>group.every(x=>x.latest().phase==='play'),'對戰開始')
    const [slow] = service.ws.clients
    Object.defineProperty(slow!, 'bufferedAmount', {get:()=>65537,configurable:true})
    await waitFor(()=>group[1]!.latest().connected.length===1 && group[1]!.latest().world.tick>9,'保護正常端')
    expect(group[1]!.latest().connected).toEqual(['B'])
    expect(service.ws.clients.size).toBe(1)
  } finally { await stop() }
},10000)

it('送出準備後尚未看見新局即退出，明確離席仍須釋放，不誤用重連寬限', async () => {
  const {party,stop,service}=await fixture()
  try {
    const [a]=await party({...spec,humans:1})
    const room=service.rooms.get(a!.ticket.room)!
    const original=a!.latest().match
    a!.ready()
    a!.leave()
    a!.s.close(leaveCode)
    await waitFor(()=>service.ws.clients.size===0,'連線未關閉')
    expect(room.match).not.toBe(original)
    await waitFor(()=>service.rooms.size===0,'離席跨過開局邊界，沒有釋放')
  } finally { await stop() }
},10000)

it('候場解散、正常局後離席與換綁舊席要主動結束，對端不必重試無效保席', async () => {
  const {party,open,service,stop}=await fixture()
  try {
    for (const play of [false,true]) {
      const [a,b]=await party()
      if (play) {
        a!.ready()
        b!.ready()
        await waitFor(()=>a!.latest().phase==='play','雙人開局')
        a!.action(-1)
        await waitFor(()=>b!.latest().phase==='end','自然終局')
      }
      const closed=once(b!.s,'close')
      a!.leave()
      expect((await closed)[0]).toBe(4101)
      expect(service.rooms.size).toBe(0)
    }
    const [owner,guest]=await party()
    const replaced=once(guest!.s,'close')
    const next=(await open(undefined,undefined,guest!.ticket.room,guest!.ticket.token))!
    expect((await replaced)[0]).toBe(4101)
    expect(next.ticket.seat).toBe('B')
    owner!.ready()
    next.ready()
    await waitFor(()=>next.latest().phase==='play','新連線開局')
    expect(next.latest().connected).toEqual(['A','B'])
  } finally { await stop() }
},10000)
