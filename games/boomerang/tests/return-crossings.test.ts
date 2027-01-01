import assert from 'node:assert/strict'
import { it } from 'vitest'
import { bounds, createTerrain, ground, launchPreview, newTerrainIds, preview, settings,
  step, type NewTerrainId } from '../index.ts'
import { dist } from '../core/geometry.ts'
import { canStand } from '../core/recovery.ts'

const right={x:1,y:0}, left={x:-1,y:0}, dash={A:{action:{kind:'dash',dir:right}}}
const point=(x:number)=>({x,y:0})
const banks:Record<NewTerrainId,[number,number]>={'sky-1':[-4,-2],'altar-3':[-1.05,1.05]}

for (const id of newTerrainIds) {
  const [near,far]=banks[id]
  for (const rule of ['drop','return'] as const) it(id+' '+rule+' 對手擠壓落點與空手踢落分開記錄',()=>{
    const initial=createTerrain(42,id,4,rule)
    const [a,b]=initial.players
    a.pos=point(near-.5)
    b.pos=point(far+.5)
    const prediction=preview(a.pos,right,0,id)
    assert.equal(prediction.how,'safe')
    assert.ok(canStand(prediction.pos,bounds(0,id),id))
    let s=step(initial,dash).state
    while (s.tick<9) s=step(s).state
    assert.ok(s.players[0].dash)
    assert.ok(!ground(s.players[0].pos,bounds(s.tick,id),id))
    const interrupted=structuredClone(s)
    interrupted.players[1].blade={phase:'down',age:0,pos:point(near-1.2),dir:left}
    const kicked=step(interrupted,{B:{action:{kind:'kick',dir:left}}})
    assert.ok(kicked.events.some(e=>e.type==='push' && e.id==='B'))
    assert.equal(kicked.state.players[0].dead,'kick')
    assert.equal(kicked.state.players[0].dash,null)
    assert.ok(!kicked.events.some(e=>e.type==='land'))
    // 同一個位置沒有出腳，最後一段會在岸邊發生身體互推。單人預覽不含這次介入。
    while (s.tick<settings.duration) s=step(s).state
    assert.ok(dist(s.players[0].pos,prediction.pos)>.1)
    assert.equal(s.players[0].dead,'fall')
    assert.equal(s.result,null)
  })

  it(id+' 兩人相隔缺口可出鏢，身體和踢擊過岸線都不享有衝刺修正',()=>{
    const s=createTerrain(42,id,2)
    const [a,b]=s.players
    a.pos=point(near-.55)
    b.pos=point(far+.55)
    let n=step(s,{A:{action:{kind:'throw',dir:right}}})
    while (!n.state.result && n.state.tick<50) n=step(n.state)
    assert.equal(n.state.result?.reason,'out')
    // 合法站位起步，B 的左邊受擠；自己沒有輸入。A 的移動把 B 推出岸。
    b.pos=point(near-.01)
    a.pos=point(b.pos.x-2*settings.radius)
    a.vel={x:settings.run,y:0}
    const pushed=step(s,{A:{move:right}})
    assert.ok(pushed.events.some(e=>e.type==='death' && e.id==='B' && e.fallKind==='body'))
    assert.equal(pushed.state.result?.reason,'fall')
    b.pos=point(near-settings.force+.05)
    a.pos=point(b.pos.x-.95)
    a.blade.phase='down'
    const kicked=step(s,{A:{action:{kind:'kick',dir:right}}})
    assert.equal(kicked.state.result?.reason,'kick')
    assert.ok(Math.abs(kicked.state.players[1].pos.x-near-.05)<1e-9)
  })
}

// 投擲提示只取得公開快照，與衝刺起步時可保留完整路徑的預覽分開量。
for (const [id,edge] of [['bridges-1',-1.3],['sky-1',-4],['altar-3',-1.05]] as const) {
  it(id+' 衝刺末刻緩衝出鏢，回溯修正依實際路徑，不受投擲提示影響',()=>{
    let s=createTerrain(42,id,2)
    s.players[0].pos=point(edge-2.72)
    const expected=preview(s.players[0].pos,right,0,id)
    assert.equal(expected.how,'fix')
    for (let i=0;i<settings.duration-1;i++) s=step(s,i===0?dash:{}).state
    assert.equal(s.players[0].dash?.left,1)
    const shown=launchPreview(s.players[0],point(0),s.tick,s.brake,id)
    const land=step(s,{A:{action:{kind:'throw',dir:right}}})
    assert.deepEqual(land.events,[{type:'land',id:'A',how:'fix'}])
    assert.deepEqual(land.state.players[0].pos,expected.pos)
    s=land.state
    for (let i=0;i<settings.windup;i++) s=step(s).state
    assert.equal(s.players[0].blade.phase,'out')
    assert.ok(dist(s.players[0].blade.pos,point(edge))<1e-9)
    // 只記錄這個已知誤報的條件，避免把誤報本身固定成規則。
    if (shown.fall) assert.ok(Math.abs(shown.pos.x-edge-.28)<1e-9)
    else assert.ok(dist(shown.pos,expected.pos)<1e-9)
  })
}
