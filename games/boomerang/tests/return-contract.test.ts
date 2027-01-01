import assert from 'node:assert/strict'
import { it } from 'vitest'
import { allTerrainIds, createState, createTerrain, createTrial, createSeries, getTerrain,
  isMapId, isTerrainId, mapIds, newTerrainIds, recordReplay, replay, replayTimeline, snapshot,
  step, terrainIds, view, type Event, type Frame, type HitRule, type Impact, type MapId,
  type Replay, type State, type TerrainId } from '../index.ts'
import { expand } from '../record.ts'
import { decode } from '../protocol.ts'
import { canStand } from '../core/recovery.ts'

const raw = (v:unknown) => replay(v as Replay)
const clone = (s:unknown) => JSON.parse(JSON.stringify(s))
const dir = { x:1, y:0 }
const packet = (v:object) => decode(JSON.stringify({v:4,...v}))
const enter = {type:'enter',password:'room',setup:{seats:4,humans:1,level:'normal',mapId:'harbor-1'}}
const trial = {radius:0.58,tactics:'original'} as const

it('六張地圖供單機選擇，原四圖順序固定，房間只收原五圖，不接受返程參數',()=>{
  assert.deepEqual(terrainIds,['castle-1','bridges-1','altar-1','outpost-1'])
  assert.deepEqual(newTerrainIds,['sky-1','altar-3'])
  assert.deepEqual(allTerrainIds,[...terrainIds,...newTerrainIds])
  assert.deepEqual(mapIds,['island-3','harbor-1','grove-1','kiln-1','aurora-1'])
  assert.ok(packet(enter))
  for (const mapId of allTerrainIds) {
    assert.ok(isTerrainId(mapId) && !isMapId(mapId))
    assert.equal(packet({...enter,setup:{...enter.setup,mapId}}),null)
    assert.equal(packet({type:'map',match:'1',mapId}),null)
    assert.throws(()=>createState(42,'duel','C150',mapId as MapId,4))
    const map=getTerrain(mapId)
    for (const point of [map,map.stages,map.walls,map.holes,map.duel,map.royale,...map.holes,...map.stages]) {
      assert.ok(Object.isFrozen(point))
    }
  }
  for (const patch of [{hitRule:'return'},{harmless:true},{version:'terrain-2'}]) {
    assert.equal(packet({...enter,setup:{...enter.setup,...patch}}),null)
    assert.equal(packet({type:'input',match:'1',tick:0,seq:1,input:patch}),null)
  }
  for (const id of ['altar-2','sky-2','__proto__',{},null]) {
    assert.equal(isTerrainId(id),false)
    assert.throws(()=>createTerrain(1,id as TerrainId,4,'return'))
  }
})

it('舊對照、房間與一般建局拒收命中返程及無傷旗標，雙人不能傳四人規則',()=>{
  const invalidTrial={...trial,hitRule:'return'}
  assert.throws(()=>createTrial(42,'duel','C150','grove-1',invalidTrial))
  for (const state of [createState(42), createState(42,'duel','C150','grove-1',4),
    createSeries(42,'duel','grove-1','S2'),createTrial(42,'duel','C150','grove-1',trial),
    createTerrain(42,'altar-1',4),createTerrain(42,'altar-3',2)]) {
    const header=recordReplay(state,[])
    for (const patch of [{hitRule:'return'},{hitRule:'drop'},{harmless:true}]) {
      assert.throws(()=>raw({...header,...patch}))
      assert.throws(()=>step({...state,...patch} as State))
      assert.throws(()=>raw({...header,frames:[{A:patch,B:{}}]}))
    }
    state.players[0].blade.harmless=true
    assert.throws(()=>step(state))
  }
  for (const rule of ['return','drop']) {
    assert.throws(()=>createTerrain(42,'sky-1',2,rule as HitRule))
  }
  for (const rule of ['B','none',null,1,false,['return'],{}]) {
    assert.throws(()=>createTerrain(42,'castle-1',4,rule as HitRule))
  }
})

for (const id of allTerrainIds) {
  const fresh = id==='sky-1' || id==='altar-3'
  for (const count of getTerrain(id).seats) {
    const options: (HitRule|undefined)[]=count===2?[undefined]:['drop','return']
    for (const rule of options) it(id+' '+count+' 席 '+(rule??'S2')+' 只接受對應版本且換席、完整與壓縮重播逐刻一致',()=>{
      const initial=()=>createTerrain(0xffffffff,id,count,rule)
      const v2=fresh || rule==='return'
      let s=initial()
      assert.equal(s.version,v2?'terrain-2':'terrain-1')
      assert.equal(s.trial?.radius,count===2?0.58:undefined)
      assert.equal(s.series,count===2?'S2':undefined)
      assert.equal(s.hitRule,v2?rule:undefined)
      if (rule==='drop') assert.deepEqual(s,createTerrain(s.seed,id,count))
      const visible=view(s,'A').world
      assert.equal(visible.hitRule,s.hitRule)
      assert.equal(Object.hasOwn(visible,'hitRule'),v2 && count===4)
      assert.ok(!('paths' in visible) && !('pending' in visible))
      visible.players[0].blade.harmless=true
      assert.equal(s.players[0].blade.harmless,undefined)
      for (const p of s.players) assert.ok(canStand(p.pos,getTerrain(id).stages[0]!,id))
      assert.throws(()=>step(s,{},['B']))
      assert.throws(()=>step({...s,version:v2?'terrain-1':'terrain-2'}))
      const states=[s], history:Event[][]=[], frames:Frame[]=[], changes:[number,Frame][]=[]
      let mirrored=initial()
      mirrored.players.reverse()
      while (!s.result && s.tick<100) {
        const input=s.tick===0?{A:{action:{kind:'throw',dir}}}:s.tick===21?{A:{turn:true}}:
          s.tick===45?{B:{action:{kind:'dash',dir:{x:-1,y:0}}}}:{}
        const impacts:Impact[]=[]
        const next=step(s,input,[],undefined,impacts)
        const other=step(mirrored,input)
        assert.deepEqual(other.events,next.events)
        assert.deepEqual({...other.state,players:[...other.state.players].reverse()},next.state)
        if (rule==='return') assert.deepEqual(next.events.filter(e=>e.type==='impact'),impacts)
        else assert.equal(next.events.some(e=>e.type==='impact'),false)
        if (s.tick===21 && count===4) assert.ok(!next.frame.A.turn)
        if (JSON.stringify(next.frame)!==JSON.stringify(frames.at(-1))) changes.push([s.tick,next.frame])
        frames.push(next.frame)
        history.push(next.events)
        s=next.state
        mirrored=other.state
        states.push(s)
      }
      const full=recordReplay(s,frames)
      const {frames:_,...header}=full
      const packed={...header,changes,ticks:s.tick,result:s.result}
      for (const source of [full,packed]) {
        const record=expand(clone(source))
        assert.deepEqual(replay(record),{state:s,events:history})
        const timeline=replayTimeline(record)
        assert.equal(timeline.length,states.length)
        let st=initial()
        for (const [i,frame] of record.frames.entries()) {
          const next=step(st,frame)
          assert.deepEqual(next.state,states[i+1])
          assert.deepEqual(next.events,history[i])
          assert.deepEqual(timeline[i+1],{view:snapshot(next.state),events:next.events})
          st=next.state
        }
      }
      const invalid:object[]=[{version:v2?'terrain-1':'terrain-2'},{version:'arena-1'},{version:'terrain-20'},
        {seats:count===4?2:4},{series:'S3'},{trial:{...trial,radius:0.49}},{mapId:'island-3'},
        {mapId:'sky-9'},{masterMode:'M1'},{hitRule:'B'},{harmless:true},{brake:'A48'},{start:'block'},
        {frames:[{...frames[0],A:{turn:true}}]},{frames:[{...frames[0],A:{hitRule:'return'}}]},
        {frames:[{...frames[0],leaving:['C']}]},{frames:[{...frames[0],B:{action:{kind:'dash',dir:{x:0,y:0}}}}]}]
      if (v2 && count===4) {
        const missing=clone(header)
        delete missing.hitRule
        assert.throws(()=>raw({...missing,frames}))
        if (!fresh) invalid.push({hitRule:'drop'})
      } else invalid.push({hitRule:'drop'},{hitRule:'return'})
      if (count===2 && fresh) invalid.push({mapId:'castle-1'})
      if (!v2) invalid.push({mapId:'sky-1'})
      for (const patch of invalid) {
        assert.throws(()=>raw({...full,...patch}),JSON.stringify(patch))
        if (!('frames' in patch)) assert.throws(()=>replay(expand({...packed,...patch})))
      }
      assert.throws(()=>expand({...packed,frames}))
    })
  }
}
