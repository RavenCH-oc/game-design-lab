import { expect, it } from 'vitest'
import { createState, player, recordReplay, replay, snapshot, type Seat } from '../index.ts'
import { decode, defaultSetup, encode, version, type Packet, type Response, type Setup, type Update } from '../protocol.ts'
import { Room, type Peer } from '../room.ts'
import { seatIds } from '../roster.ts'
import { target } from '../ui/input.ts'
import { localView, outgoing, relativeSeat, verdict } from '../ui/perspective.ts'

const setup: Setup = { seats: 4, humans: 4, mapId: 'aurora-1', level: 'hard' }
const right = { x: 1, y: 0 }

it('個人戰果使用自己的死因，勝者沿用該局造型，不被下一局選角改動',()=>{
  const world = snapshot(createState(5,'duel','C150','harbor-1',4))
  const next = { A:'pip', B:'ember', C:'pip', D:'bolt' } as const
  const update = {world,cast:next,finalCast:{...next,B:'bolt' as const},forfeit:null}
  expect(verdict('D',update)).toBe('')
  world.result = {winner:'B',reason:'slash',deaths:[{id:'A',cause:'back'},{id:'C',cause:'out'},{id:'D',cause:'slash'}]}
  expect(verdict('A',update)).toBe('落敗 · 回程鏢 · B 鉚釘勝出')
  expect(verdict('C',update)).toBe('落敗 · 去程鏢 · B 鉚釘勝出')
  expect(verdict('B',update)).toBe('勝利 · 揮砍')
  expect(verdict('D',update)).toBe('落敗 · 揮砍 · B 鉚釘勝出')
})
const none = (): Peer => ({ send() {}, close() {} })

function group(spec = setup, graceMs: 10000 | 30000 = 10000) {
  let id = 0
  const room = new Room(0, () => (++id).toString(16).padStart(32,'0'), { setup: spec, graceMs })
  const messages: Update[] = []
  const a = { send(m: Response) { if (m.type === 'world') messages.push(m) }, close() {} }
  for (const seat of room.humans) expect(room.attach(seat === 'A' ? a : none(), 0)).toBe(seat)
  function start() {
    for (const seat of room.humans) room.ready(seat,room.match,room.revision)
    expect(room.phase).toBe('play')
  }
  const packet = (): Packet => ({ type:'input', match:room.match, tick:room.state.tick, seq:1, input:{ move:right } })
  function detach(seat: Seat, at: number, voluntary = false) {
    room.detach(seat,room.slots[seat].peer!,at,voluntary)
  }
  return { room, messages, start, packet, detach }
}

it('協定 4 僅接受允許的入席組合、地圖、等級、造型及重連欄位', () => {
  const enter = { v:version, type:'enter', password:'', actor:'pip', setup }
  const test = (patch: object) => decode(JSON.stringify({ ...enter,...patch }))
  expect(test({})).toEqual(enter)
  for (const value of [{ v:3 }, { actor:'other' }, { actor:'__proto__' }, { room:'FFA123' },
    { token:'a'.repeat(32) }, { seed:1 }, { ready:true }]) expect(test(value)).toBeNull()
  for (const invalid of [{ seats:2,humans:1 }, { seats:2,humans:3 }, { seats:3 }, { humans:0 },
    { humans:1.2 }, { humans:5 }, { mapId:'island-2' }, { level:'constructor' }, { mapId:[] },
    { level:'fixed' }, { graceMs:30000 }, { mode:'B' }]) {
    expect(test({setup:{ ...setup,...invalid }})).toBeNull()
  }
  for (const action of [{ type:'actor', actor:'other' }, { type:'map', mapId:'x' },
    { type:'leave', seat:'B' }, { type:'map', mapId:'kiln-1', tick:2 }]) {
    expect(decode(JSON.stringify({ v:version,match:'one',...action }))).toBeNull()
  }
  expect(test({setup:undefined, room:'123ABC', token:'b'.repeat(32)})).toBeNull()
  expect(decode(encode({type:'enter',room:'123ABC',token:'f'.repeat(32),password:''}))).not.toBeNull()
})

it('兩席預設 D+，準備只對目前方案有效，終局可換場與角色但保留本局畫面，再戰換種子', () => {
  const { room, start, packet, messages } = group({ ...defaultSetup })
  expect(room.mode).toBe('D+')
  const lobby = room.match
  room.ready('A',lobby,0)
  room.map('B',lobby,'grove-1')
  room.select('B',lobby,'B')
  expect(room.revision).toBe(0)
  room.actor('B',lobby,'ember')
  room.map('A',lobby,'grove-1')
  expect(room.revision).toBe(2)
  expect(room.slots.A.ready).toBe(false)
  room.ready('B',lobby,1)
  expect(room.slots.B.ready).toBe(false)
  start()
  const first = room.match, action = packet(), seed = room.state.seed
  room.actor('B',first,'bolt')
  room.map('A',first,'kiln-1')
  room.select('A',first,'B')
  expect([room.cast.B,room.state.mapId,room.mode]).toEqual(['ember','grove-1','D+'])
  expect(room.input('A',{...action,input:{ action:{kind:'dash',dir:{x:-1,y:0}} }})).toBe(true)
  for (let i=1; i<=15; i++) room.advance(i*17)
  expect(room.phase).toBe('end')
  room.map('A',first,'kiln-1')
  room.actor('B',first,'pip')
  room.select('A',first,'B')
  const end = messages.at(-1)!
  expect([end.setup.mapId,end.world.mapId,end.cast.B,localView('B',end).cast.A]).toEqual(['kiln-1','grove-1','pip','ember'])
  start()
  expect(room.mode).toBe('B')
  expect(room.match).not.toBe(first)
  expect(room.state.seed).toBe(seed+1)
  expect(room.state.mapId).toBe('kiln-1')
  expect(room.input('A',action)).toBe(false)
  expect(room.cursor).toBe(0)
  expect(room.slots.A.ack).toBe(0)
  expect(room.attach(none(),300)).toBeUndefined()
})

it('新席沿用預設造型不改方案，帶入不同造型要重按，重連保留原身份及他席確認', () => {
  let id = 0
  const room = new Room(0, () => String(++id), { setup })
  expect(room.attach(none(),0,undefined,'bolt')).toBe('A')
  expect(room.revision).toBe(0)
  room.ready('A',room.match,0)
  expect(room.attach(none(),1,undefined,'bolt')).toBe('B')
  expect(room.slots.A.ready).toBe(true)
  room.ready('B',room.match,0)
  expect(room.attach(none(),2,undefined,'pip')).toBe('C')
  expect(room.revision).toBe(1)
  for (const seat of room.humans) {
    room.ready(seat,room.match,0)
    expect(room.slots[seat].ready).toBe(false)
  }
  room.ready('B',room.match,1)
  room.detach('C',room.slots.C.peer!,3)
  expect(room.attach(none(),4,room.slots.C.token,'ember')).toBe('C')
  expect(room.cast.C).toBe('pip')
  expect(room.revision).toBe(1)
  expect(room.slots.B.ready).toBe(true)
  expect(room.attach(none(),5,undefined,'ember')).toBe('D')
  expect(room.revision).toBe(2)
  expect(room.slots.B.ready).toBe(false)
})

it.each([10000,30000] as const)('雙人 %i ms 到期與淘汰同刻，保留核心戰果與十五秒離席結算', graceMs => {
  const { room, messages, start, packet, detach } = group({ ...defaultSetup }, graceMs)
  start()
  detach('B',0)
  // 10 秒時 A 向外衝刺落地，30 秒時兩人靜止同時遭塌陷。全程逐刻運行，不改局面。
  for (let t = 1; t <= graceMs * 60 / 1000; t++) {
    if (graceMs === 10000 && t === 589) {
      expect(room.input('A',{ ...packet(),input:{ action:{kind:'dash',dir:{x:-1,y:0}} } })).toBe(true)
    }
    expect(room.advance(t*1000/60)).toBe(true)
    if (t < graceMs * 60 / 1000) expect(room.phase).toBe('play')
  }
  const result = room.state.result!
  expect(result.reason).toBe(graceMs === 10000 ? 'fall' : 'double')
  expect(result.winner).toBe(graceMs === 10000 ? 'B' : null)
  expect(messages.at(-1)).toMatchObject({ phase:'end', departed:['B'], forfeit:null, world:{ result } })
  expect(room.frames.every(f=>!f.leaving)).toBe(true)
  expect(replay(recordReplay(room.state,room.frames)).state).toEqual(room.state)
  expect(room.advance(graceMs+17)).toBe(true)
  room.ready('A',room.match,room.revision)
  expect(room.slots.A.ready).toBe(false)
  expect(room.advance(graceMs+14999)).toBe(true)
  expect(room.advance(graceMs+15000)).toBe(false)
})

it('公開整包在無事件時仍能重建四個視角，鏡像操作可逆，原包不變', () => {
  const { room, messages, start, packet } = group()
  room.actor('D',room.match,'bolt')
  start()
  for (const seat of seatIds) {
    room.input(seat,{...packet(),input:{ move:right,aim:right,action:{kind:'throw',dir:right} }})
  }
  for (let i=0; i<13; i++) room.advance(i*17)
  room.publish([], 'A')
  const wire = encode(messages.at(-1)!)
  expect(wire).not.toMatch(/"(pending|paths|seed|token|deadline|queue|password|frames|heldInput)":/)
  const m = JSON.parse(wire) as Update
  expect(m.events).toEqual([])
  for (const seat of seatIds) {
    const { world, cast } = localView(seat,m)
    const actual = player(room.state,seat), p = world.players[0]
    expect([world.mapId,p.id,cast.A]).toEqual(['aurora-1','A',room.cast[seat]])
    expect(p.pos.x).toBeLessThan(0)
    expect(new Set(world.players.map(p=>p.id)).size).toBe(4)
    expect(p.blade.pos.x).toBe((seat === 'B'||seat === 'D') ? -actual.blade.pos.x : actual.blade.pos.x)
    const input = {move:right,aim:right,action:{kind:'throw' as const,dir:right},cancel:false}
    expect(outgoing(seat,outgoing(seat,input))).toEqual(input)
    for (const id of seatIds) expect(relativeSeat(seat,relativeSeat(seat,id))).toBe(id)
  }
  expect(JSON.stringify(m)).toBe(wire)
})

it.each([10000,30000] as const)('%i ms 保席中立，原席輪替、禁止補位，同刻離席可重播', graceMs => {
  const {room, messages, start, packet, detach} = group(setup,graceMs)
  start()
  const token = room.slots.D.token
  expect(room.input('D',packet())).toBe(true)
  detach('D',0)
  room.advance(50)
  expect(room.frames.at(-1)?.D).toEqual({})
  expect(room.attach(none(),10)).toBeUndefined()
  expect(room.attach(none(),graceMs-1,token)).toBe('D')
  expect(room.attach(none(),graceMs-1,token)).toBeUndefined()
  detach('D',graceMs)
  detach('B',graceMs)
  room.advance(2*graceMs-1)
  expect(player(room.state,'D').dead).toBeUndefined()
  expect(room.attach(none(),2*graceMs,room.slots.D.token)).toBeUndefined()
  room.advance(2*graceMs)
  expect(room.frames.at(-1)?.leaving).toEqual(['B','D'])
  expect(room.phase).toBe('play')
  expect(messages.at(-1)?.departed).toEqual(['B','D'])
  expect(room.input('B',packet())).toBe(false)
  detach('C',2*graceMs+10,true)
  room.advance(2*graceMs+11)
  expect(room.state.result?.winner).toBe('A')
  expect(room.forfeit).toBeNull()
  expect(replay(recordReplay(room.state,room.frames)).state).toEqual(room.state)
  room.ready('A',room.match,room.revision)
  expect(room.slots.A.ready).toBe(false)
  expect(room.advance(2*graceMs+15011)).toBe(false)
})

it('出局保留公開視野，未消費的輸入不能復活，仍在房內的選手可以重賽', () => {
  const { room, start, messages, packet } = group()
  start()
  for (const seat of ['A','C','D'] as const) {
    room.input(seat,{ ...packet(),input:outgoing(seat,{action:{kind:'dash',dir:{x:-1,y:0}}}) })
    for (let i=0; i<15; i++) room.advance(room.state.tick*17)
    expect(room.input('A',{...packet(),seq:2})).toBe(false)
  }
  expect(messages.some(m=>m.phase==='play' && m.world.players[0].dead && m.world.tick>20)).toBe(true)
  expect(messages.at(-1)?.world.result?.winner).toBe('B')
  expect(room.frames[22]?.A).toEqual({})
  start()
  expect(room.input('A',packet())).toBe(true)
})

it('兩個對手交錯時，準星採用實際點投目標的畫面位置', () => {
  const world = snapshot(createState(7,'duel','C150','harbor-1',4))
  const [a,b,c] = world.players
  a.pos = {x:0,y:0}
  b.pos = {x:1.1,y:0}
  c!.pos = {x:-1.2,y:0}
  const sample = snapshot(world)
  sample.players[0].pos.x = -.2
  sample.players[1].pos.x = 1.2
  expect(target(world).id).toBe('B')
  expect(target(sample).id).toBe('C')
  expect(target(sample,world)).toBe(sample.players[1])
  expect(target(sample,world).pos).toEqual({x:1.2,y:0})
  b.dead='out'
  expect(target(sample,world).id).toBe('C')
})
it('四人點投與按下近戰只看公開敵人，先通視再距離與面向，不靠陣列順序', () => {
  const world = snapshot(createState(7,'duel','C150','harbor-1',4))
  const [a,b,c,d] = world.players
  a.pos = {x:-5,y:0}
  a.face = {x:0,y:1}
  b.pos = {x:-2,y:0}
  c!.pos = {x:-5,y:-4}
  d!.pos = {x:-5,y:4}
  expect(target(world)).toBe(d)
  world.players.reverse()
  expect(target(world)).toBe(d)
  d!.dead = 'fall'
  expect(target(world)).toBe(c)
  c!.dead = 'leave'
  expect(target(world)).toBe(b)
})
