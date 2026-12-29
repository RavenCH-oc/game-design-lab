import { deepStrictEqual } from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { it, expect } from 'vitest'
import { createTerrain, createSeries, createState, createTrial, snapshot, step, recordReplay, replay,
  replayTimeline, terrainIds, isTerrainId, getTerrain, getMap, isMapId, mapIds, settings as c,
  type MapId, type Frame, type Replay, type TerrainId, type Vec } from '../index.ts'
import { add, bounds, clearance, crossesVoid, dist, ground, inside, preview, scale, slide, sub, unit, wall, warning } from '../core/geometry.ts'
import { canPickUp, canStand, nearestStand, recoveryPath } from '../core/recovery.ts'
import { capsuleHit } from '../core/capsule.ts'
import { fly, strikes } from '../core/combat.ts'
import { shotPreview } from '../ui/projection.ts'
import { expand } from '../record.ts'
import { decode } from '../protocol.ts'
import { makeRoute } from '../ai/routes.ts'
import { buildTerrainExample } from '../ui/terrain-example.ts'

const right = {x:1,y:0}, left = {x:-1,y:0}
const raw = (r: unknown) => replay(r as Replay)
const packet = (fields:object) => decode(JSON.stringify({v:4,...fields}))
const setup = { seats:2, humans:2, level:'normal', mapId:'harbor-1' }
const shot = {A:{ action:{kind:'throw',dir:right} }}
const trial = {radius:0.58,tactics:'original'} as const

it('新場地只供明示單機建局，原五圖、v4 建房、換圖與一般回放不擴充',()=>{
  expect(mapIds).toEqual(['island-3','harbor-1','grove-1','kiln-1','aurora-1'])
  const enter = {type:'enter',password:'room',setup}
  const change = {type:'map',match:'1',mapId:'grove-1'}
  expect(packet(enter)).not.toBeNull()
  expect(packet(change)).not.toBeNull()
  for(const id of [...terrainIds,'castle-2','__proto__',null,{},['altar-1']]) {
    expect(isMapId(id)).toBe(false)
    expect(packet({...enter,setup:{...setup,mapId:id}})).toBeNull()
    expect(packet({...change,mapId:id})).toBeNull()
    const legacy = id as MapId
    expect(()=>createState(42,'duel','C150',legacy,4)).toThrow()
    expect(()=>createSeries(42,'duel',legacy,'S2')).toThrow()
    expect(()=>createTrial(42,'duel','C150',legacy,trial)).toThrow()
    for(const state of [createState(42), createState(42,'duel','C150','grove-1',4),
      createTrial(42,'duel','C150','grove-1',trial), createSeries(42,'duel','grove-1','S2')]) {
      expect(()=>raw({...recordReplay(state,[]),mapId:id})).toThrow()
    }
    if(!isTerrainId(id)) expect(()=>createTerrain(42,id as TerrainId,2)).toThrow()
  }
  expect(()=>createTerrain(1,'grove-1' as TerrainId,2)).toThrow()
  expect(()=>createTerrain(1,'castle-1',3 as 4)).toThrow()
  expect(()=>createTerrain(1,'outpost-1',2)).toThrow()
  expect(()=>raw({...recordReplay(createTerrain(1,'castle-1',2),[]),mapId:'outpost-1'})).toThrow()
  expect(()=>createTerrain(-1,'bridges-1',2)).toThrow()
})

for(const id of terrainIds) {
  const map = getTerrain(id)
  it(map.name+' 地形固定、四次警示、切角與半轉相符',()=>{
    expect(getMap(id)).toBe(map)
    expect(map.stages.map(s=>s.tick)).toEqual([0,1200,1800,2280,2520])
    for(const entry of [map,map.seats,map.duel,map.royale,map.stages,...map.stages,map.holes,...map.holes,
      map.walls,...map.walls,...map.walls.flatMap(w=>[w.a,w.b])]) expect(Object.isFrozen(entry)).toBe(true)
    for(const s of map.stages) {
      expect(bounds(s.tick,id)).toBe(s)
      if(s.tick) {
        expect(warning(s.tick-c.warning-1,id)).toBeUndefined()
        expect(warning(s.tick-c.warning,id)).toBe(s)
        expect(warning(s.tick-1,id)).toBe(s)
        expect(warning(s.tick,id)).toBeUndefined()
      }
      if(s.cut) {
        const edge = {x:s.x-s.cut/2,y:s.y-s.cut/2}
        expect(inside(edge,s)).toBe(true)
        expect(clearance(edge,s)).toBeCloseTo(0,9)
        expect(inside(add(edge,right,1e-5),s)).toBe(false)
      }
      for(const x of [-1,1]) for(const y of [-1,1]) {
        const p={x:x*s.x*0.7,y:y*s.y*0.7}
        expect(canStand(p,s,id)).toBe(canStand(scale(p,-1),s,id))
      }
    }
  })

  for (const count of map.seats) it(map.name+' '+count+' 席完整與壓縮回放、換席及模式隔離',()=>{
    let s = createTerrain(42,id,count)
    expect(s.version).toBe('terrain-1')
    expect(s.series).toBe(count===2?'S2':undefined)
    expect(s.trial).toEqual(count===2?trial:undefined)
    expect(s.players).toHaveLength(count)
    for(const p of s.players) expect(canStand(p.pos,bounds(0,id),id)).toBe(true)
    expect(()=>step(s,{},['B'])).toThrow()
    expect(()=>step({...s,version:'arena-1'})).toThrow()
    expect(()=>step({...s,brake:'B90'})).toThrow()
    const timeline = [{view:snapshot(s),events:[] as ReturnType<typeof step>['events']}]
    const frames: Frame[] = []
    const changes: [number,Frame][] = []
    const alternate = structuredClone(s)
    alternate.players.reverse()
    let shuffled = alternate
    while(!s.result && s.tick<175) {
      const input = s.tick === 0 ? shot : s.tick===21 ? {A:{turn:true}} : s.tick===85 ?
        {B:{action:{kind:'dash',dir:left}}} : {}
      const n = step(s,input), m = step(shuffled,input)
      deepStrictEqual(m.events,n.events)
      shuffled=m.state
      deepStrictEqual({...shuffled,players:[...shuffled.players].reverse()},n.state)
      if(JSON.stringify(n.frame)!==JSON.stringify(frames.at(-1))) changes.push([s.tick,n.frame])
      frames.push(n.frame)
      s=n.state
      timeline.push({view:snapshot(s),events:n.events})
    }
    const full=recordReplay(s,frames), {frames:_,...header}=full
    const packed={...header,ticks:s.tick,changes,result:s.result}
    for(const r of [full,packed]) {
      const record=expand(JSON.parse(JSON.stringify(r)))
      deepStrictEqual(replayTimeline(record),timeline)
      deepStrictEqual(replay(record).state,s)
    }
    for(const fields of [{mapId:'grove-1'},{mapId:'future'},{version:'series-1'},{version:'arena-1'},
      {masterMode:'M1'},{level:'hard'},{walls:[]},{turnAt:13},
      {seats:count===2?4:2},{brake:'B90'},{start:'block'},{series:'S3'},{trial:{...trial,radius:0.49}},
      {trial:{...trial,tactics:'commit'}},{frames:[{...frames[0],leaving:['A']}]},
      {frames:[{...frames[0],A:{turn:true}}]}, {frames:[{...frames[0],A:{aim:{x:NaN,y:0}}}]},
      {frames:[{...frames[0],A:{action:{kind:'jump',dir:right}}}]}]) {
      expect(()=>raw({...full,...fields})).toThrow()
    }
  })
}

for(const id of terrainIds) it(id+' 四席剩兩席仍是混戰，二按無效且回放拒收折返與已出局席位的移動',()=>{
  let s=createTerrain(42,id,4)
  const frames:Frame[]=[]
  function advance(input:unknown) {
    const n=step(s,input)
    frames.push(n.frame)
    s=n.state
    return n
  }
  while(!s.players[2]!.dead && s.tick<60) advance({C:{move:{x:0,y:1}},D:{move:{x:0,y:-1}}})
  expect(s.players.map(p=>p.dead)).toEqual([undefined,undefined,'fall','fall'])
  expect(s.result).toBeNull()
  advance(shot)
  for(let i=1;i<c.windup+12;i++) advance({})
  expect(s.players[0].blade).toMatchObject({phase:'out',age:12})
  const n=advance({A:{turn:true},C:{move:right}})
  expect(n.frame).toEqual({A:{},B:{},C:{},D:{}})
  expect(n.state.players[0].blade).toMatchObject({phase:'out',age:13})
  const full=recordReplay(s,frames)
  expect(full).toMatchObject({version:'terrain-1',seats:4})
  expect(full).not.toHaveProperty('trial')
  expect(full).not.toHaveProperty('series')
  deepStrictEqual(replay(full).state,s)
  for(const extra of [{A:{turn:true}},{C:{move:right}}] as const) {
    const edited=[...frames.slice(0,-1),{...n.frame,...extra}]
    expect(()=>raw({...full,frames:edited})).toThrow()
    expect(()=>recordReplay(s,edited)).toThrow()
  }
})

it('同一個導航函式重複交錯換圖和縮圈會重建圖，舊局結果不受影響',()=>{
  const cached=makeRoute(), p={x:-5,y:0}, goal={x:5,y:0}
  for(const id of [...terrainIds,...mapIds,...terrainIds]) for(const tick of [0,1800,0]) {
    const run=(route:ReturnType<typeof makeRoute>)=>route(p,goal,right,tick,1,id)
    deepStrictEqual(run(cached),run(makeRoute()))
  }
})

it('斜牆有精確的側邊與端圓。貼邊可滑、離牆可走、正切只撞一次',()=>{
  const w={a:{x:0,y:0},b:{x:3,y:4},r:0.4}, axis={x:0.6,y:0.8}, n={x:-0.8,y:0.6}
  const q=scale(w.b,0.5), from=add(q,n,2)
  expect(capsuleHit(from,scale(n,-4),0.1,[w]).time).toBeCloseTo(0.375,10)
  const edge=add(q,n,0.5)
  expect(capsuleHit(edge,n,0.1,[w]).time).toBe(Infinity)
  expect(capsuleHit(edge,scale(axis,8),0.1,[w]).time).toBe(Infinity)
  expect(capsuleHit(edge,scale(n,-1),0.1,[w]).time).toBe(0)
  const tip=add(w.b,axis,0.5)
  expect(capsuleHit(add(tip,n,2),scale(n,-4),0.1,[w]).time).toBeCloseTo(0.5,7)
  expect(capsuleHit(add(add(tip,n,2),axis,1e-6),scale(n,-4),0.1,[w]).time).toBe(Infinity)
})

it('古堡斜牆擋刀、踢、拾取與去回程，在同一條預覽線首撞',()=>{
  const id='castle-1'
  const w=getTerrain(id).walls.find(w=>dist(w.a,w.b)>1)!
  const axis=unit(sub(w.b,w.a)), normal={x:-axis.y,y:axis.x}, center=scale(add(w.a,w.b),0.5)
  const s=createTerrain(42,id,2), [a,b]=s.players
  a.pos=add(center,normal,-w.r-c.radius)
  b.pos=add(center,normal,w.r+c.radius)
  expect(wall(a.pos,sub(b.pos,a.pos),0,id).time).toBeLessThan(1)
  for (const kind of ['slash','kick'] as const) {
    a.stance={kind,dir:normal,left:1}
    expect(strikes(a,b,kind,id)).toBe(false)
  }
  expect(canPickUp(add(center,normal,-w.r-0.01),add(center,normal,w.r+0.01),s.version,id)).toBe(false)
  const path=slide(a.pos,add(normal,axis,0.5),id)
  expect(dist(path.at(-1)!,add(a.pos,axis,0.5))).toBeLessThan(1e-9)
  // 繞到牆端，雙方都在合法站位且確實進入踢擊距離，僅有牆阻擋。
  const corner=add(w.b,axis,0.31)
  a.pos=add(corner,normal,-0.64)
  b.pos=add(corner,normal,0.64)
  for (const p of [a,b]) expect(canStand(p.pos,bounds(0,id),id)).toBe(true)
  expect(dist(a.pos,b.pos)).toBeLessThan(c.kick)
  for (const kind of ['slash','kick'] as const) {
    a.stance={kind,dir:normal,left:1}
    expect(strikes(a,b,kind,'harbor-1')).toBe(true)
    expect(strikes(a,b,kind,id)).toBe(false)
  }
  for(const phase of ['out','back'] as const) {
    const origin=add(center,normal,-w.r-c.blade-0.01)
    a.blade={pos:origin,dir:normal,phase,age:0}
    if(phase==='back') a.pos=add(center,normal,w.r+c.radius+1)
    const events:ReturnType<typeof step>['events']=[]
    const before=new Map(s.players.map(p=>[p.id,p.pos]))
    expect(fly(a,s.players,before,events,id,0.58)).toBeNull()
    expect(events).toEqual([{type:'wall',id:'A'}])
    expect(dist(shotPreview(origin,normal,id).end,a.blade.pos)).toBeLessThan(1e-9)
  }
})

it('港灣可在 0.30 m 整修正，超出即落水。踢到只差一點仍不補岸',()=>{
  const id='bridges-1', pit=getTerrain(id).holes.find(h=>h.top<0 && h.bottom>0)!
  const size=bounds(0,id), point=(x:number)=>({x,y:0})
  for(const gap of [0.29999,0.30,0.30001]) {
    const pos=point(pit.right-3-gap)
    expect(canStand(pos,size,id)).toBe(true)
    const dash=preview(pos,right,0,id)
    expect(dash.how).toBe(gap<=0.30?'fix':'fall')
    expect(crossesVoid(pos,point(pit.right+0.1),size,id)).toBe(true)
  }
  const s=createTerrain(42,id,2),[a,b]=s.players
  b.pos=point(pit.left-c.force+0.05)
  a.pos=add(b.pos,left,1)
  a.blade.phase='down'
  const n=step(s,{A:{action:{kind:'kick',dir:right}}})
  expect(n.state.result?.reason).toBe('kick')
  expect(n.state.players[1].pos.x).toBeCloseTo(pit.left+0.05,9)
  expect(ground(n.state.players[1].pos,size,id)).toBe(false)
})

it('祭壇中央不是地面。鏢可以穿坑，落在坑心須回岸，岸內能正常拾取',()=>{
  const id='altar-1', size=bounds(0,id), pos={x:0,y:0}
  expect(canStand(pos,size,id)).toBe(false)
  const to=nearestStand(pos,size,id)
  expect(canStand(to,size,id)).toBe(true)
  const path=recoveryPath(pos,size,id)!
  expect(path.at(-1)).toEqual(to)
  expect(canPickUp(to,path.at(-1)!,'terrain-1',id)).toBe(true)
  const s=createTerrain(42,id,2)
  s.players[0].pos={x:-3,y:0}
  s.players[1].pos={x:3,y:0}
  let n=step(s,shot)
  while(!n.state.result && n.state.tick<60) n=step(n.state)
  expect(n.state.result?.reason).toBe('out')
})

it('對手介入才會改變衝刺預覽，受踢中止立即落水，不得補到下一岸',()=>{
  const id='bridges-1', s=createTerrain(25,id,2)
  const [a,b]=s.players
  a.pos={x:-1.55,y:0}
  b.pos={x:1.55,y:0}
  const predicted=preview(a.pos,right,0,id)
  expect(predicted.how).toBe('safe')
  let n=step(s,{A:{action:{kind:'dash',dir:right}}})
  while(n.state.tick<8) n=step(n.state)
  const interrupted=structuredClone(n.state)
  interrupted.players[1].blade.phase='down'
  const kicked=step(interrupted,{B:{action:{kind:'kick',dir:left}}})
  expect(kicked.state.result?.reason).toBe('kick')
  expect(kicked.state.players[0].dash).toBeNull()
  while(n.state.tick<12) n=step(n.state)
  // 沒有踢也會在岸邊相撞，不能把單人預覽當成包含對手未來操作的承諾。
  expect(dist(n.state.players[0].pos,predicted.pos)).toBeGreaterThan(0.1)
})

for(const [id,name,ticks] of [['castle-1','corner',[243,253]],['bridges-1','edge',[163,166]],
  ['altar-1','lane',[152,108]]] as const) it(id+' 的一招對照只讀取同圖、同模式與正確結算',()=>{
  for(const control of [false,true]) {
    const file=new URL('../trials/terrain/skill-'+name+(control?'-control':'')+'.json',import.meta.url)
    const data=JSON.parse(readFileSync(file,'utf8'))
    const clip=buildTerrainExample(data,id,control)
    expect(clip.last).toBe(ticks[control?1:0])
    expect(clip.at(clip.last).view.result?.winner).toBe(control?'B':'A')
    expect(clip.at(0).view.series).toBe('S2')
    expect(()=>buildTerrainExample(data,id,!control)).toThrow()
    expect(()=>buildTerrainExample(data,'outpost-1',control)).toThrow()
    expect(()=>buildTerrainExample({...data,seed:1},id,control)).toThrow()
    expect(()=>buildTerrainExample({...data,result:null},id,control)).toThrow()
  }
})
