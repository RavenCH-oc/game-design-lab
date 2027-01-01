import assert from 'node:assert/strict'
import { createTerrain, recordReplay, replay, snapshot, step } from '../core/engine.ts'
import { crossesVoid, dist, scale, slide, sub, unit } from '../core/geometry.ts'
import { terrains } from '../core/layouts.ts'
import { canStand } from '../core/recovery.ts'
import type { TerrainId } from '../core/terrain.ts'
import type { Event, Frame, Seat, Vec } from '../core/types.ts'
import type { gateMetrics } from './terrain-survey-gates.ts'
import { clear, spacing } from './terrain-survey-geometry.ts'

// 入選後回到遊戲實作。每個合法格點和兩向步行邊都要符合獨立預篩的預測。
export function verifyGrid(id: TerrainId) {
  const s = terrains[id], n=1/spacing
  let starts=0, points=0, steps=0
  // 祭壇四席的 x 落在半格上，從完整精度的實際出生點接到最近格，才可沿用連通結果。
  const first=s.stages[0]!
  for (const count of s.seats) for (const {pos} of createTerrain(0,id,count).players) {
    const q={x:Math.round(pos.x*n)/n,y:Math.round(pos.y*n)/n}
    assert(canStand(pos,first,id) && clear(s,first,q,pos))
    assert(!crossesVoid(pos,q,first,id) && dist(q,slide(pos,sub(q,pos),id).at(-1)!)<1e-8)
    starts++
  }
  const directions = [{x:spacing,y:0},{x:0,y:spacing},{x:-spacing,y:0},{x:0,y:-spacing}]
  for (const b of s.stages) {
    const nx=Math.ceil(b.x*n)+1, ny=Math.ceil(b.y*n)+1
    for (let i=-nx;i<=nx;i++) for (let j=-ny;j<=ny;j++) {
      const p={x:i/n,y:j/n}
      const safe=clear(s,b,p)
      assert.equal(canStand(p,b,id),safe)
      points++
      if (!safe) continue
      for (const d of directions) {
        const q={x:p.x+d.x,y:p.y+d.y}
        if (!clear(s,b,q,p)) continue
        let at=p
        for (const end of slide(p,d,id)) {
          assert(!crossesVoid(at,end,b,id))
          at=end
        }
        assert(dist(q,at)<1e-8)
        steps++
      }
    }
  }
  return { starts, points, steps }
}

// A→D→B→C→A。四席先各走到不同的過門點，警示出現後才向相鄰出生點移動。
// 不出招也不預讀輸入，另把同一條外繞路線留在原地，檢查第一圈關門。
export function walkGates(metrics: ReturnType<typeof gateMetrics>, via:'middle'|'rim', leave: boolean) {
  const id='outpost-1', seed=7422108
  let state=createTerrain(seed,id,4)
  const route = snapshot(state).players.map(({id,pos}) => {
    const xAxis=pos.x*pos.y<0
    const q=xAxis ? {x:pos.x,y:-pos.y} : {x:-pos.x,y:pos.y}
    const leg=metrics.routes.find(r=>r.xAxis===xAxis &&
      (xAxis ? r[via]!.at.x*pos.x>0 : r[via]!.at.y*pos.y>0))!
    return {id,gate:leg[via]!.at,destination:q}
  })
  let warned=0, arrived=0, returned=0
  const frames:Frame[]=[], events:Event[][]=[]
  const shrink=terrains[id].stages[1]!.tick
  while (state.tick<shrink) {
    const world=snapshot(state)
    const input:Partial<Record<Seat,{ move:Vec }>>={}
    for (const {id,pos} of world.players) {
      const leg=route.find(r=>r.id===id)!
      const goal=warned && leave ? leg.destination : leg.gate
      const d=dist(pos,goal)
      if (d>0.02) input[id]={move:scale(unit(sub(goal,pos)), Math.min(1,d*6))}
    }
    if (!Object.keys(input).length) {
      if (!warned) arrived ||= state.tick
      else if (leave) returned ||= state.tick
    }
    const next=step(state,input)
    frames.push(next.frame)
    events.push(next.events)
    state=next.state
    if (next.events.some(e=>e.type==='warning')) warned=state.tick
    assert(!state.result || state.tick===shrink)
  }
  assert(arrived && arrived<warned)
  const collapsed=state.players.filter(p=>p.dead==='collapse').length
  if (leave) assert(returned && returned<shrink && !state.result && !state.players.some(p=>p.dead))
  else assert.equal(collapsed,4)
  assert.deepEqual(replay(recordReplay(state,frames)),{state,events})
  return { seed, via, leave, arrived, warned, returned, shrink, collapsed }
}
