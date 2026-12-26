import { expect, it } from 'vitest'
import { defaultSetup } from '../protocol.ts'
import { lineup } from '../roster.ts'
import { LobbyActions, type LobbyAction } from '../ui/lobby-actions.ts'

type State = Parameters<LobbyActions['receive']>[0]
const base: State = {
  match:'one', phase:'lobby', revision:2, mode:'D+', setup:defaultSetup,
  cast:lineup(), forfeit:null, departed:[], ready:[],
}
const ready = {type:'ready',match:'one',revision:2} as const
const map = {type:'map',match:'one',mapId:'kiln-1'} as const
const actor = {type:'actor',match:'one',actor:'ember'} as const
const mode = {type:'select',match:'one',mode:'B'} as const
function fixture() {
  const actions = new LobbyActions(), sent: LobbyAction[] = []
  const send = (m: LobbyAction) => sent.push(m)
  return { actions, sent, send }
}

it('延遲的舊快照不能擅自解鎖準備，換圖、角色與同步各自確認',()=>{
  const { actions:a, sent, send } = fixture()
  for (const op of [actor,map,mode,ready]) {
    a.queue(op)
    a.flush(20,send)
  }
  expect(sent).toEqual([actor,map,mode])
  a.receive({...base,cast:{...base.cast,B:'ember'},revision:3},'A')
  expect(a.choice('actor')).toEqual(actor)
  expect(a.choice('map')).toEqual(map)
  const after = {...base,cast:lineup('ember'),setup:{...base.setup,mapId:map.mapId},revision:5}
  a.receive(after,'A')
  expect(a.choice('actor')).toBeUndefined()
  expect(a.choice('map')).toBeUndefined()
  expect(a.choice('select')).toEqual(mode)
  a.receive({...after,mode:'B',revision:6},'A')
  expect(a.busy).toBe(false)
})

it('連按準備只送一次，對方確認不代替本人確認，改版時釋放',()=>{
  const { actions:a, sent, send } = fixture()
  for (let t=0;t<100;t++) {
    a.queue(ready)
    a.flush(t,send)
    a.receive({...base,ready:['B']},'A')
  }
  expect(sent).toEqual([ready])
  a.receive({...base,revision:3},'A')
  expect(a.busy).toBe(false)
  a.queue({...ready,revision:3})
  a.flush(101,send)
  a.receive({...base,ready:['A'],revision:3},'A')
  expect(a.busy).toBe(false)
  expect(sent).toHaveLength(2)
})

function full() {
  const f = fixture()
  for (let t=0;t<5;t++) expect(f.actions.optional(t)).toBe(true)
  expect(f.actions.optional(5)).toBe(false)
  f.actions.queue(map)
  f.actions.flush(6,f.send)
  f.actions.receive({...base,setup:{...base.setup,mapId:map.mapId}},'A')
  expect(f.sent).toEqual([map])
  return f
}

it('額度用完後短暫排隊，準備期間若改方案，不能按原方案自動開局',()=>{
  const {actions:a,sent,send} = full()
  a.queue(ready)
  expect(a.flush(10,send)).toBe(1190)
  a.queue(actor)
  expect(a.choice('ready')).toBeUndefined()
  a.queue(mode)
  expect(a.flush(1199.9,send)).toBe(1)
  expect(a.flush(1200,send)).toBe(1)
  expect(a.flush(1201,send)).toBeUndefined()
  expect(sent).toEqual([map,actor,mode])
  a.reset()
  expect(a.busy).toBe(false)
  expect(a.optional(1202)).toBe(true)
})

it('開戰、換局、離場、房間結束及改版會丟棄未送的確認',()=>{
  const changes: Partial<State>[] = [{phase:'play'},{match:'two'},{departed:['A']},{forfeit:'B'},{revision:3}]
  for (const change of changes) {
    const {actions:a,sent,send} = full()
    a.queue(ready)
    a.flush(10,send)
    a.receive({...base,...change},'A')
    a.flush(1500,send)
    expect(sent).toEqual([map])
    expect(a.busy).toBe(false)
  }
})

it('重接不會沿用舊佇列，入房也占一次，連續輔助請求仍會預留下一次操作',()=>{
  const {actions:a,sent,send} = full()
  a.queue(ready)
  a.flush(15,send)
  a.enter(100)
  expect(a.busy).toBe(false)
  expect(Array.from({length:8},(_,i)=>a.optional(101+i))).toEqual([true,true,true,true,false,false,false,false])
  a.queue({...actor,match:'new'})
  expect(a.flush(110,send)).toBeUndefined()
  expect(a.flush(2000,send)).toBeUndefined()
  expect(sent).toEqual([map,{...actor,match:'new'}])
})

it('已準備後改版只提醒原本有同意的席位，不能沿用舊同意開局',()=>{
  const {actions:a,sent,send}=fixture()
  expect(a.needsConfirmation('one',2)).toBe(false)
  a.queue(ready)
  a.flush(10,send)
  a.receive({...base,ready:['A']},'A')
  expect(a.needsConfirmation('one',2)).toBe(false)
  a.receive({...base,revision:3},'A')
  expect(a.needsConfirmation('one',3)).toBe(true)
  expect(a.needsConfirmation('one',5)).toBe(true)
  expect(a.needsConfirmation('two',5)).toBe(false)
  a.flush(500,send)
  expect(sent).toEqual([ready])
  a.queue({...ready,revision:5})
  expect(a.needsConfirmation('one',5)).toBe(false)
  a.flush(501,send)
  expect(sent).toEqual([ready,{...ready,revision:5}])
})

it('回覆未到也能得知設定已改，離開和重接都清除原提示',()=>{
  const {actions:a,sent,send}=full()
  a.queue(ready)
  a.flush(10,send)
  a.receive({...base,revision:3},'B')
  expect(a.needsConfirmation('one',3)).toBe(true)
  expect(a.busy).toBe(false)
  a.flush(2000,send)
  expect(sent).toEqual([map])
  a.enter(2100)
  expect(a.needsConfirmation('one',3)).toBe(false)
})
