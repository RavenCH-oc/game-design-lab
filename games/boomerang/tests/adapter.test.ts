import { expect, it } from 'vitest'
import { Room, type Peer } from '../room.ts'
import { decode, defaultSetup, encode, version, type Response, type Update } from '../protocol.ts'
import { bounds, createState, getMap, ground, normalizeFrame, recordReplay, replay,
  replayTimeline, step, warning } from '../index.ts'
import { canStand } from '../core/recovery.ts'

// 用記憶體內的兩個收件者示範 Room 外層的責任。實際身分認證和排程留在伺服器。
it('首包順序、事件游標、指定席同步與雙人棄權',()=>{
  let serial=0
  const now=456_000
  const room=new Room(now,()=>(++serial).toString(16).padStart(32,'0'))
  expect(room.setup).toEqual({mapId:'harbor-1',seats:2,humans:2,level:'normal'})
  function join() {
    const inbox: Response[]=[]
    const peer: Peer={send:m=>inbox.push(m),close:()=>{}}
    const seat=room.attach(peer,now)!
    expect(inbox).toHaveLength(0)
    peer.send({type:'seat',seat,room:'123ABC',token:room.slots[seat].token})
    room.publish()
    expect(inbox.map(m=>m.type)).toEqual(['seat','world'])
    const last=()=>{
      const wire=encode(inbox.at(-1)!)
      expect(decode(wire)).toBeNull()
      const packet=JSON.parse(wire)
      expect(packet).toMatchObject({v:version,type:'world'})
      return packet as Update
    }
    return {peer,last,seat,inbox}
  }
  const a=join(),b=join()
  expect([a.seat,b.seat]).toEqual(['A','B'])
  const lobby=a.last()
  expect(lobby.connected).toEqual(['A','B'])
  for(const seat of room.humans) room.ready(seat,lobby.match,lobby.revision)
  const {match}=a.last()
  expect(match).not.toBe(lobby.match)
  expect(room.input('B',{type:'input',match,seq:1,tick:0,input:{action:{kind:'slash',dir:{x:-1,y:0}}}})).toBe(true)
  expect(room.advance(now+17)).toBe(true)
  expect(a.last()).toMatchObject({cursor:1,world:{tick:1},events:[{id:1,event:{type:'action',id:'B',kind:'slash'}}]})
  const previous=b.inbox.length
  room.publish([],a.seat)
  expect(a.last()).toMatchObject({cursor:1,events:[],world:{tick:1}})
  expect(b.inbox).toHaveLength(previous)
  room.detach(b.seat,b.peer,now+18,true)
  expect(room.advance(now+34)).toBe(true)
  expect(a.last()).toMatchObject({phase:'end',forfeit:'B',world:{result:null},events:[]})
  const saved=recordReplay(room.state,room.frames)
  expect(replay(saved).state.result).toBeNull()
  expect(replay(saved).events.flat().some(e=>e.type==='end')).toBe(false)
  expect(room.advance(now+34+14_999)).toBe(true)
  expect(room.advance(now+34+15_000)).toBe(false)
  room.dispose()
  expect(room.frames).toHaveLength(0)
  expect(room.slots.A.peer).toBeUndefined()
})

it('回放事件從第 1 刻起，時間軸含第 0 刻，混戰離席必須顯式傳入',()=>{
  const initial=createState(42,'duel','C150','harbor-1',4)
  const one=step(initial,{},['D'])
  const two=step(one.state,{},['C','B'])
  const saved=recordReplay(two.state,[one.frame,two.frame])
  const played=replay(saved), timeline=replayTimeline(saved)
  expect(timeline[0]).toMatchObject({view:{tick:0},events:[]})
  expect(timeline[1]!.events).toEqual(played.events[0])
  expect(timeline[2]!.events).toEqual(played.events[1])
  expect(played.events[0]).toEqual([{type:'death',id:'D',cause:'leave'}])
  expect(played.state.result?.deaths.map(d=>d.id)).toEqual(['B','C','D'])
  expect(timeline[1]!.view.players[3]).toMatchObject({dead:'leave',blade:{phase:'held'}})
  expect(normalizeFrame(one.frame,4).leaving).toBeUndefined()
  expect(step(initial,one.frame).state.players[3]?.dead).toBeUndefined()
  const rebuilt=saved.frames.reduce((s,f)=>step(s,f,f.leaving).state,initial)
  expect(rebuilt).toEqual(played.state)
  expect(rebuilt).toEqual(two.state)
})

it('明示建房需要完整設定，即使雙人也必須指定難度',()=>{
  const request={v:version,type:'enter',password:''}
  const spec=defaultSetup
  expect(decode(JSON.stringify(request))).toMatchObject(request)
  expect(decode(JSON.stringify({...request,setup:{...spec,level:undefined}}))).toBeNull()
  expect(decode(JSON.stringify({...request,setup:spec}))).toMatchObject({setup:spec})
})

it('柱下仍有地面，預警當刻有別於塌陷生效刻',()=>{
  const map='harbor-1', center=getMap(map).pillars[0]!
  expect(ground(center,bounds(0),map)).toBe(true)
  expect(canStand(center,bounds(0),map)).toBe(false)
  const state=createState(42,'duel','C150',map)
  state.tick=1079
  const out=step(state)
  expect(out.events).toEqual([{type:'warning',tick:1080}])
  expect(warning(out.state.tick)?.tick).toBe(1200)
})
