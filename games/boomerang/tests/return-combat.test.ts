import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { canStart, createTerrain, player, replayTimeline, step, view, type HitRule, type Snapshot } from '../index.ts'
import { forecast, intercept } from '../ai/forecast.ts'
import { dist } from '../core/geometry.ts'
import { expand } from '../record.ts'

const right = {x:1,y:0}, left = {x:-1,y:0}
const slash = {action:{kind:'slash',dir:right}}

// 構造小於一刻的掃掠反例。可從原生出生點重播的整段操作另見下方戰例。
function field(phase:'out'|'back', x:number, y=0, age=30, rule:HitRule='return') {
  const s=createTerrain(42,'bridges-1',4,rule), a=player(s,'A')
  a.pos={x:-5,y}
  a.blade={phase,pos:{x,y},dir:phase==='out'?right:left,age}
  return s
}
const blade = (s:Snapshot) => player(s,'A').blade

it('去程命中移動敵人與落鏢版同點，下一刻才以 4 m/s 返航，接住前仍可踢',()=>{
  const hit = (rule:HitRule) => {
    const s=field('out',-3.6,0,12,rule)
    player(s,'B').pos={x:-3,y:0}
    return step(s,{B:{move:left}})
  }
  const old=hit('drop'), n=hit('return')
  const delta=(13.5-9*12.5/48)/60
  expect(blade(old.state).phase).toBe('down')
  expect(old.events).toEqual([{type:'death',id:'B',cause:'out'}])
  expect(blade(n.state).pos).toEqual(blade(old.state).pos)
  expect(blade(n.state).pos.x).toBeCloseTo(-3.6+delta*(0.6-0.49)/(delta+0.01),12)
  expect(blade(n.state)).toMatchObject({phase:'back',age:0})
  expect(blade(n.state)).not.toHaveProperty('harmless')
  expect(n.events).toEqual([{type:'impact',id:'A',phase:'out',targets:['B']},...old.events])
  expect(canStart(player(n.state,'A'),'kick')).toBe(true)
  expect(canStart(player(n.state,'A'),'throw')).toBe(false)
  const next=step(n.state)
  expect(blade(next.state).pos.x).toBeCloseTo(blade(n.state).pos.x-4/60,12)
  expect(blade(next.state).age).toBe(1)
})

it('近身去程命中點即使已在接鏢範圍，也不於該刻直接交回',()=>{
  const s=field('out',-4.8,0,5)
  player(s,'B').pos={x:-4.2,y:0}
  const n=step(s)
  expect(blade(n.state).phase).toBe('back')
  expect(dist(blade(n.state).pos,player(n.state,'A').pos)).toBeLessThan(0.49)
  expect(n.events.map(e=>e.type)).toEqual(['impact','death'])
  expect(step(n.state).events).toEqual([{type:'catch',id:'A'}])
})

for (const phase of ['out','back'] as const) {
  it(phase+' 仍按 0.49 m 判斷，0.50 m 擦身不命中',()=>{
    const s=field(phase,-3.3,0,12)
    player(s,'B').pos={x:-3.3,y:0.5}
    expect(step(s).events).toEqual([])
  })
  it(phase+' 兩人並列最早接觸只觸發一次，不依陣列順序挑選目標',()=>{
    const s=field(phase,phase==='out'?-3.4:-2.5,0,20)
    player(s,'B').pos={x:-2.96,y:0.36}
    player(s,'C').pos={x:-2.96,y:-0.36}
    player(s,'D').pos={x:phase==='out'?-2.15:-3.8,y:0}
    const first=step(s)
    s.players.reverse()
    const shuffled=step(s)
    expect(shuffled.events).toEqual(first.events)
    expect(shuffled.state.players.reverse()).toEqual(first.state.players)
    expect(first.events).toEqual([{type:'impact',id:'A',phase,targets:['B','C']},
      {type:'death',id:'B',cause:phase},{type:'death',id:'C',cause:phase}])
    expect(blade(first.state).harmless).toBe(phase==='out'?undefined:true)
    let next=first
    for (let i=0;i<30 && blade(next.state).phase!=='held';i++) next=step(next.state)
    expect(next.events).toEqual([{type:'catch',id:'A'}])
    expect(player(next.state,'D').dead).toBeUndefined()
    expect(next.state.result).toBeNull()
  })
}

it('沿用三人以上的十億分之一刻並列容差，略晚於窗口就不能一併淘汰',()=>{
  function targets(delay:number) {
    const s=field('out',-3.4,0,12)
    const speed=(13.5-9*12.5/48)/60
    player(s,'B').pos={x:-2.96,y:0.36}
    player(s,'C').pos={x:-2.96+speed*delay,y:-0.36}
    return step(s).events.find(e=>e.type==='impact')?.targets
  }
  expect(targets(0.9e-9)).toEqual(['B','C'])
  expect(targets(1.1e-9)).toEqual(['B'])
})

it('回程只取最早的一組，後段同刻穿過另一人的身體，保持當刻位移與下一刻加速度',()=>{
  const s=field('back',-2.5,0,20)
  player(s,'B').pos={x:-2.90,y:0.36}
  player(s,'C').pos={x:-3.00,y:-0.36}
  const n=step(s)
  expect(n.events).toEqual([{type:'impact',id:'A',phase:'back',targets:['B']},{type:'death',id:'B',cause:'back'}])
  const b=blade(n.state)
  expect(b).toMatchObject({phase:'back',age:21,harmless:true})
  expect(b.pos.x).toBeCloseTo(-2.5-(4+28*20/60)/60,12)
  expect(dist(player(n.state,'C').pos,b.pos)).toBeLessThan(0.49)
  const next=step(n.state)
  expect(next.events).toEqual([])
  expect(blade(next.state).pos.x).toBeCloseTo(b.pos.x-(4+28*21/60)/60,12)
})

it('回程先命中再於同刻撞柱，貼柱前停止，落地後清除無傷標記',()=>{
  const s=field('back',-2.39,1.95)
  player(s,'B').pos={x:-2.485,y:1.462}
  const n=step(s)
  expect(n.events.map(e=>e.type)).toEqual(['impact','wall','death'])
  expect(blade(n.state).pos.x).toBeCloseTo(-3.25+0.54+0.13,12)
  expect(blade(n.state).phase).toBe('down')
  expect(blade(n.state)).not.toHaveProperty('harmless')
})

it('回程先命中再於同刻被格擋，死因仍優先於同刻斬擊',()=>{
  const s=field('back',-2.5)
  player(s,'B').pos={x:-3,y:0}
  player(s,'D').pos={x:-3.85,y:0}
  const n=step(s,{D:slash})
  expect(n.events.map(e=>e.type)).toEqual(['action','impact','parry','death'])
  expect(player(n.state,'B').dead).toBe('back')
  expect(blade(n.state).pos.x).toBeCloseTo(-3.85+1.1,12)
  expect(blade(n.state).phase).toBe('down')
  expect(blade(n.state)).not.toHaveProperty('harmless')
})

it('同刻先擦中敵人再碰到主人仍能接住',()=>{
  const s=field('back',-4.30)
  player(s,'B').pos={x:-4.37,y:0.489}
  const n=step(s)
  expect(n.events.map(e=>e.type)).toEqual(['impact','catch','death'])
  expect(blade(n.state).phase).toBe('held')
  expect(blade(n.state)).not.toHaveProperty('harmless')
})

it('無傷鏢在深淵上被擋仍須回岸，之後才可由主人走近拾回',()=>{
  const s=field('back',-0.1)
  player(s,'C').dead='back'
  blade(s).harmless=true
  player(s,'D').pos={x:-1.35,y:0}
  let n=step(s,{D:slash})
  expect(n.events.map(e=>e.type)).toEqual(['action','parry','shore'])
  expect(blade(n.state)).toMatchObject({phase:'down',pos:{x:-1.3,y:0}})
  expect(blade(n.state)).not.toHaveProperty('harmless')
  while (blade(n.state).phase==='down' && n.state.tick<40) n=step(n.state,{A:{move:right}})
  expect(n.state.tick).toBe(39)
  expect(n.events).toEqual([{type:'pickup',id:'A'}])
})

it('回程同時接觸仍按牆、格擋、接住、命中排序',()=>{
  const rock=field('back',-2.58,1.95)
  player(rock,'B').pos={x:-2.3,y:2.3}
  player(rock,'D').pos={x:-2.75,y:0.87}
  expect(step(rock,{D:{action:{kind:'slash',dir:{x:0,y:1}}}}).events.map(e=>e.type)).toEqual(['action','wall'])
  const block=field('back',-4.55)
  player(block,'B').pos={x:-4.1,y:0}
  player(block,'D').pos={x:-4.65,y:0.95}
  const events=step(block,{D:{action:{kind:'slash',dir:{x:0,y:-1}}}}).events
  expect(events.map(e=>e.type)).toContain('parry')
  expect(events.some(e=>e.type==='impact' || e.type==='catch')).toBe(false)
  const caught=field('back',-4.55)
  player(caught,'B').pos={x:-4.1,y:0}
  expect(step(caught).events).toEqual([{type:'catch',id:'A'}])
})

it('公開無傷回程不觸發 AI 閃避與格擋，主人重新持鏢時刻仍按實際回程推算',()=>{
  const s=field('back',-2.5)
  const path=Array.from({length:16},()=>({x:-3.5,y:0}))
  function observe() {
    const {world}=view(s,'B')
    return forecast(player(world,'A'),15,world)
  }
  const live=observe()
  expect(intercept([live],path,0,s.mapId).urgent).toBeLessThan(Infinity)
  blade(s).harmless=true
  const spent=observe()
  expect(spent.rays.filter(Boolean)).toHaveLength(0)
  expect(intercept([spent],path,0,s.mapId)).toEqual({urgent:Infinity,aim:undefined})
  expect(spent.armedAt).toBe(live.armedAt)
  let n=s
  while (blade(n).phase==='back' && n.tick<15) n=step(n).state
  expect(blade(n).phase).toBe('held')
  expect(spent.armedAt).toBe(n.tick)
})

function clip(name:string) {
  const data=readFileSync(new URL('../trials/return/combat/'+name+'.json',import.meta.url),'utf8')
  const record=expand(JSON.parse(data)), timeline=replayTimeline(record)
  expect(timeline.at(-1)!.view.result).toEqual(record.result)
  expect(timeline.length).toBe(record.ticks!+1)
  return (tick:number)=>timeline[tick]!
}

it('雙橋戰例先去程、再踢入回程、無傷掠過第四人、接回後重投，少踢則換人被擊中',()=>{
  const play=clip('kick'), omit=clip('omit'), drop=clip('drop')
  expect(player(play(246).view,'C').dead).toBe('out')
  expect(blade(play(246).view).phase).toBe('back')
  expect(blade(drop(246).view).phase).toBe('down')
  expect(play(258).events).toContainEqual({type:'push',id:'A'})
  expect(player(play(266).view,'D').dead).toBe('back')
  expect(player(omit(274).view,'D').dead).toBeUndefined()
  expect(player(omit(274).view,'B').dead).toBe('back')
  const at=play(275).view
  expect(blade(at).harmless).toBe(true)
  expect(dist(blade(at).pos,player(at,'B').pos)).toBeLessThan(0.1)
  expect(play(277).events).toEqual([{type:'catch',id:'A'}])
  expect(blade(play(286).view)).not.toHaveProperty('harmless')
  expect(play(289).view.result).toMatchObject({winner:'A',reason:'out'})
})

it('雙橋反例可擋有傷或無傷鏢，也可趁投手未接住時斬殺，死亡清鏢不等於接住',()=>{
  expect(clip('guard')(264).events).toContainEqual({type:'parry',id:'D'})
  expect(clip('intercept')(272).events).toContainEqual({type:'parry',id:'B'})
  const end=clip('counter')(275)
  expect(end.view.result).toMatchObject({winner:'B',reason:'slash'})
  expect(end.events.some(e=>e.type==='catch')).toBe(false)
  expect(blade(end.view).phase).toBe('held')
  expect(blade(end.view)).not.toHaveProperty('harmless')
})

it('未命中保持完整去程、停留與回程首殺，無傷撞柱仍能召回，並列與互殺不漏算',()=>{
  const back=clip('back'), wall=clip('wall'), trade=clip('trade')
  expect(blade(back(257).view)).toMatchObject({phase:'out',age:47})
  expect(blade(back(258).view)).toMatchObject({phase:'hover',age:0})
  expect(blade(back(266).view)).toMatchObject({phase:'hover',age:8})
  expect(blade(back(267).view)).toMatchObject({phase:'back',age:0})
  expect(blade(back(299).view).harmless).toBe(true)
  expect(player(back(299).view,'D').dead).toBe('back')
  expect(back(303).events).toEqual([{type:'catch',id:'A'}])
  expect(player(wall(313).view,'C').blade.harmless).toBe(true)
  expect(wall(314).events).toEqual([{type:'wall',id:'C'}])
  expect(wall(362).events).toEqual([{type:'recalled',id:'C'}])
  expect(clip('tie')(249).events).toContainEqual({type:'impact',id:'A',phase:'out',targets:['B','C']})
  expect(trade(246).events.map(e=>e.type)).toEqual(['impact','impact','death','death'])
  expect(trade(246).view.players.every(p=>p.blade.phase==='held')).toBe(true)
})
