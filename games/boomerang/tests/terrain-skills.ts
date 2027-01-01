import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createTerrain, canStart, canTurn, other, player, view, step, snapshot, replay, replayTimeline,
  recordReplay, type DuelSeat, type TerrainId, type Frame, type LocalInput, type Move, type View, type Vec } from '../index.ts'
import { unit, sub, dist, scale, length } from '../core/geometry.ts'
import { expand } from '../record.ts'

const plans={
  corner:{map:'castle-1',variants:[8,6,10,12,14],goal:'back'},
  cross:{map:'bridges-1',variants:[82,74,78,86,90],goal:'slash'},
  wrongSide:{map:'bridges-1',variants:[165,159,162,168,171],goal:'kick'},
  longReach:{map:'bridges-1',variants:[165,159,162,168,171],goal:'kick'},
  edge:{map:'bridges-1',variants:[165,159,162,168,171],goal:'kick'},
  lane:{map:'altar-1',variants:[1.45,0.75,1.1,1.8,2.3],goal:'out'},
} as const
type Plan=keyof typeof plans
const seed=8302100
const right={x:1,y:0}, down={x:0,y:1}

// 兩個輸入器各自保留自己的進度。移動用公開位置校正，t 為按下前的世界刻。
function script(plan:Plan,hero:DuelSeat,variant:number,omit:boolean) {
  const sign=hero==='A'?1:-1
  let waypoint=0, pressed=false, attacked=false
  return ({self,world}:View):LocalInput=>{
    const p=player(world,self),q=player(world,other(self)),t=world.tick
    const lead=self===hero, offset=sub(q.pos,p.pos), enemy=unit(offset)
    const local=(v:Vec)=>({x:sign*v.x || 0,y:sign*v.y || 0})
    function walk(path:number[][]):LocalInput {
      const target=path[waypoint]
      if(!target) return {aim:enemy}
      const d=sub(local({x:target[0]!,y:target[1]!}),p.pos)
      if(length(d)<0.05) {waypoint++;return {aim:enemy}}
      return {move:scale(unit(d),Math.min(1,length(d)*6)),aim:enemy}
    }
    function use(kind:Move,dir=enemy):LocalInput {
      assert.ok(canStart(p,kind),[plan,t,self,kind].join('/'))
      return {aim:dir,action:{kind,dir}}
    }
    function key(kind:Move,dir:Vec) {
      pressed=true
      return omit?{aim:dir}:use(kind,dir)
    }
    if(plan==='corner') {
      if(lead) {
        if(t===215) return use('throw',local(right))
        if(!pressed && canTurn(p,world.series)) {
          pressed=true
          return omit?{}:{turn:true}
        }
      } else {
        if(t<215) return walk([[6.5,-2.95],[-4.8,-2.95]])
        if(!pressed && q.blade.phase==='out' && q.blade.age>=variant) {
          pressed=true
          return use('dash',local(down))
        }
        if(pressed && !p.dash) {
          if(length(offset)<1.36 && canStart(p,'slash')) return use('slash')
          return {move:enemy,aim:enemy}
        }
      }
    }
    if(plan==='cross') {
      if(t<74) return walk(lead?[[-1.55,0]]:[[2.5,0]])
      if(lead && t===75) return key('dash',local(right))
      if(lead && t===84) return use('slash',local(right))
      if(!lead && t===variant) return use('throw',local({x:-1,y:0}))
    }
    if(plan==='edge'||plan==='wrongSide'||plan==='longReach') {
      if(t<150) {
        const x=plan==='wrongSide'?0:0.42, y=plan==='edge'?-2.55:-2.85
        return walk(lead?[[-6.5,y],[-x,y]]:[[6.5,-3.38],[x,-3.38],[x,-1.75]])
      }
      if(lead && t===150) return use('throw',local({x:-1,y:0}))
      if(lead && t===162) return key('kick',local(down)) // 同一方向，實際推力由兩人連線決定。
      if(!lead && t===variant) return use('slash')
    }
    if(plan==='lane') {
      if(t<60) return walk(lead?[[-3.25,0]]:[[3.25,0]])
      if(!lead && t===64) return use('throw')
      if(lead && !pressed && q.blade.phase==='out' && dist(p.pos,q.blade.pos)<=variant) return key('slash',enemy)
      if(lead && q.blade.phase==='down' && !attacked && canStart(p,'throw')) {
        attacked=true
        return use('throw')
      }
    }
    return {aim:enemy}
  }
}

function run(key:Plan,map:TerrainId,variant:number,hero:DuelSeat,omit:boolean) {
  const controllers={A:script(key,hero,variant,omit),B:script(key,hero,variant,omit)}
  let s=createTerrain(seed,map,2)
  const frames:Frame[]=[], changes:[number,Frame][]=[], actions:string[]=[], states:string[]=[]
  const timeline=[JSON.stringify({view:snapshot(s),events:[]})]
  while(!s.result && s.tick<360) {
    const input={A:controllers.A(view(s,'A')),B:controllers.B(view(s,'B'))}
    const n=step(s,input)
    for(const id of ['A','B'] as const) {
      assert.equal(n.frame[id].turn,input[id].turn)
      if(input[id].action) assert.ok(n.events.some(e=>e.type==='action' && e.id===id && e.kind===input[id].action?.kind))
    }
    if(JSON.stringify(n.frame)!==JSON.stringify(frames.at(-1))) changes.push([s.tick,n.frame])
    frames.push(n.frame)
    s=n.state
    states.push(JSON.stringify(s))
    timeline.push(JSON.stringify({view:snapshot(s),events:n.events}))
    for(const e of n.events) if('id' in e) {
      const tag=e.id===hero?'P':'Q'
      actions.push(s.tick+' '+tag+' '+(e.type==='action'?e.kind:e.type==='death'?'death-'+e.cause:e.type==='land'?e.how:e.type))
    }
  }
  const full=recordReplay(s,frames), {frames:_,...header}=full
  const record={...header,ticks:s.tick,result:s.result,changes}
  for(const source of [full,record]) {
    const r=expand(JSON.parse(JSON.stringify(source)))
    assert.deepEqual(replayTimeline(r).map(t=>JSON.stringify(t)),timeline)
    assert.equal(JSON.stringify(replay(r).state),JSON.stringify(s))
    let state=createTerrain(r.seed,map,2)
    for(const [i,f] of r.frames.entries()) {
      state=step(state,f).state
      assert.equal(JSON.stringify(state),states[i])
    }
  }
  const win=s.result?.winner===hero
  const won=win && s.result?.reason===plans[key].goal && (key!=='lane'||actions.some(a=>a.endsWith('P parry')))
  return {key,variant,hero,omit,won,win,tick:s.tick,reason:s.result?.reason??'clip',actions,record}
}
const out=new URL('../trials/terrain/',import.meta.url)
function save(name:string,value:unknown) {
  const data=JSON.stringify(value)+'\n', file=new URL(name,out)
  if(process.argv.includes('--write')) writeFileSync(file,data)
  if(process.argv.includes('--check')) assert.ok(readFileSync(file,'utf8').trim()===data.trim(),name)
}
const rows=[]
for(const key of Object.keys(plans) as Plan[]) {
  const {map,variants}=plans[key]
  const examples=[]
  for(const variant of variants) {
    const pair=(seat:DuelSeat)=>[run(key,map,variant,seat,false),run(key,map,variant,seat,true)] as const
    const a=pair('A'),b=pair('B')
    for(const i of [0,1] as const) {
      // 同刻內仍按 A、B 結算，半轉會交換兩席事件的相對順序。分角色保留各自的順序。
      for(const role of [' P ',' Q ']) assert.deepEqual(a[i].actions.filter(x=>x.includes(role)),b[i].actions.filter(x=>x.includes(role)))
      assert.equal(a[i].win,b[i].win)
      for(const {record:_,...row} of [a[i],b[i]]) rows.push(row)
    }
    examples.push(a)
    console.log(key,variant,...a.map(r=>[r.reason,r.tick,r.win]))
    if(process.argv.includes('--detail')) console.log(...a.map(r=>r.actions.join(', ')))
  }
  const [success,control]=examples.find(([a,b])=>a.won && !b.win)??examples[0]!
  save('skill-'+key+'.json',success.record)
  save('skill-'+key+'-control.json',control.record)
  const failure=examples.find(([r])=>!r.won)
  if(failure && failure[0]!==success) save('skill-'+key+'-miss.json',failure[0].record)
}
save('skills.json',rows)
