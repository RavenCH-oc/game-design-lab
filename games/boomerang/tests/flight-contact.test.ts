import { expect, it } from 'vitest'
import { createState, createTrial, step, recordReplay, replay, replayTimeline, snapshot, view, radii, type Passage, type Frame, type State } from '../index.ts'

import { fly } from '../core/combat.ts'
import { passage } from '../core/contact.ts'
import { dist } from '../core/geometry.ts'

function setup(radius: 0.49|0.58|0.64) {
  return radius === radii.A ? createState(42,'throw','C150','harbor-1') :
    createTrial(42,'throw','C150','harbor-1',{radius,tactics:'original'})
}
function tangent(y: number,radius: 0.49|0.58|0.64 = 0.49) {
  const s = setup(radius)
  const [a,b] = s.players
  b.pos = b.blade.pos = { x:0, y:0 }
  a.blade = { phase:'out', age:0, dir:{x:1,y:0}, pos:{x:-0.1,y} }
  return step(s).state.result?.reason
}

it('保留歷史相切反例，兩個新距離均須命中切線且不吃外側',()=>{
  expect(tangent(0.49-1e-8)).toBe('out')
  expect(tangent(0.49+1e-8)).toBeUndefined()
  expect(tangent(0.49)).toBeUndefined()
  for (const radius of [0.58,0.64] as const) {
    expect(tangent(radius,radius)).toBe('out')
    expect(tangent(radius-1e-8,radius)).toBe('out')
    expect(tangent(radius+1e-8,radius)).toBeUndefined()
  }
})

const right = {x:1,y:0}
const origin = {x:0,y:0}
for (const radius of Object.values(radii)) {
  for (const phase of ['out','back'] as const) {
    it(radius+' '+phase+' 靜止、相向與橫移都用相對掃掠，首接觸即停',()=>{
      for (const travel of [origin,{x:-0.25,y:0},{x:0,y:-0.25}]) {
        const s = setup(radius), [a,b] = s.players
        a.pos = {x:2,y:0}
        b.pos = {...travel}
        a.blade = {phase,age:phase==='out'?0:32,dir:right,pos:{x:-radius-0.12,y:0}}
        const trace: Passage[] = []
        const hit = fly(a,s.players,new Map([['A',a.pos],['B',origin]]),[],s.mapId,radius,trace)
        expect(hit?.targets).toEqual(['B'])
        expect(trace[0]?.reason).toBe('hit')
        expect(trace[0]?.distance).toBeCloseTo(radius,10)
        expect(trace[0]?.fraction).toBeCloseTo(trace[0]!.until,10)
      }
    })
  }
  it(radius+' 停留九刻穿過中心無傷，第十刻回程生效',()=>{
    let s=setup(radius)
    s.players[1].pos = origin
    s.players[0].blade = {phase:'hover',pos:origin,dir:right,age:0}
    const trace: Passage[] = []
    for(let n=0;n<9;n++) s=step(s,{},[],trace).state
    expect(s.result).toBeNull()
    expect(trace.map(x=>x.reason)).toEqual(Array(9).fill('hover'))
    expect(step(s).state.result?.reason).toBe('back')
  })
  it(radius+' 撞柱截短、柱後無傷、同刻格擋與主人接回不隨血線變動',()=>{
    const s=setup(radius), [a,b] = s.players
    a.blade={phase:'out',pos:{x:2.31,y:0},dir:right,age:0}
    b.pos={x:4.9,y:0}
    const trace: Passage[]=[]
    const wall=step(s,{},[],trace)
    expect(wall.state.result).toBeNull()
    expect(trace[0]?.reason).toBe('wall')
    expect(trace[0]?.blade.x).toBeCloseTo(2.37,10)
    b.pos=origin
    a.blade.pos={x:-radius-0.05,y:0}
    const parry=step(s,{B:{action:{kind:'slash',dir:{x:-1,y:0}}}},[],trace)
    expect(parry.events).toContainEqual({type:'parry',id:'B'})
    expect(trace[1]?.reason).toBe('parry')
    a.pos=origin
    b.pos={x:2,y:0}
    a.blade={phase:'back',age:32,pos:{x:-0.72,y:0},dir:right}
    step(s,{},[],trace)
    expect(trace[2]?.reason).toBe('catch')
    expect(trace[2]?.blade.x).toBeCloseTo(-0.49,10)
  })
}

it('同段同刻牆早於格擋，反之也先停在格擋點，不穿柱延伸',()=>{
  // 合成鏢與敵人快速相向，以同刻內的相對時間製造兩種先後。
  for (const x of [3.75,3.25]) {
    const s=setup(0.64), [a,b]=s.players
    a.blade={phase:'out',age:0,pos:{x:2.3,y:0},dir:right}
    b.pos={x:3.1,y:0}
    b.stance={kind:'slash',left:3,dir:{x:-1,y:0}}
    const trace: Passage[]=[]
    fly(a,s.players,new Map([['A',a.pos],['B',{x,y:0}]]),[],s.mapId,0.64,trace)
    expect(trace[0]?.reason).toBe(x>3.5?'wall':'parry')
  }
})

it('橫移高速貼邊兩端都在圈外，最近點在中途，先碰牆時只量到牆',()=>{
  const closest = (until:number)=>passage('A','out','clear',{x:-0.1,y:0.51},{x:0.1,y:0},origin,{x:-0.1,y:0},0.49,until)
  expect(closest(1).fraction).toBeCloseTo(0.5)
  expect(closest(1).distance).toBeCloseTo(0.51)
  expect(closest(0.2).distance).toBeGreaterThan(0.51)
  expect(dist(closest(0.2).blade,closest(0.2).center)).toBeCloseTo(closest(0.2).distance)
})

it('明示版本與參數逐刻重建，不可把試驗設定套入原版或四席',()=>{
  let s=setup(0.58)
  const frames:Frame[]=[]
  const trajectory=[snapshot(s)]
  while(!s.result && s.tick<120) {
    const input=s.tick?{}:{A:{action:{kind:'throw',dir:right}}}
    const next=step(s,input,[],[])
    expect(next).toEqual(step(s,input))
    s=next.state
    frames.push(next.frame)
    trajectory.push(snapshot(s))
  }
  const raw=JSON.parse(JSON.stringify(recordReplay(s,frames)))
  expect(raw.version).toBe('flight-1')
  expect(raw.trial.radius).toBe(0.58)
  expect(replayTimeline(raw).map(m=>m.view)).toEqual(trajectory)
  expect(view(s,'B').world.trial).not.toBe(s.trial)
  const old=setup(0.49)
  expect(snapshot(old)).not.toHaveProperty('trial')
  expect(()=>step({...old,trial:s.trial} as State)).toThrow()
  for(const change of [{version:'arena-1'},{seats:4},{trial:undefined},{trial:{radius:0.9,tactics:'commit'}},
    {trial:{radius:0.58,tactics:'other'}}]) expect(()=>replay({...raw,...change})).toThrow()
})
