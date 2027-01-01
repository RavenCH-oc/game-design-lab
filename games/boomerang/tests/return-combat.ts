// 從雙橋港灣四人出生點逐刻送招。腳本只讀各自的公開視野，不直接改初態或飛鏢。
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { canStart, createTerrain, other, player, recordReplay, replay, replayTimeline, snapshot, step, view,
  type Event, type Frame, type Input, type Move, type Seat, type Vec, type View } from '../index.ts'
import { expand } from '../record.ts'

const scripts = ['kick','counter','drop','omit','guard','intercept','back','wall','tie','trade'] as const
type Script = typeof scripts[number]
const seed = 420999, map = 'bridges-1', seats = ['A','B','C','D'] as const
const up = {x:0,y:-1}, down = {x:0,y:1}, left = {x:-1,y:0}, right = {x:1,y:0}
const orient = (dir:Vec, flip:boolean) => flip ? {x:-dir.x || 0,y:-dir.y || 0} : dir
const role = (id:Seat, flip:boolean) => flip ? other(id) : id

function decide(key:Script, flip:boolean, {world,self}:View):Input {
  const me = player(world,self), id = role(self,flip), t = world.tick
  const walk = (dir:Vec) => ({move:orient(dir,flip)})
  function act(kind:Move, dir:Vec, walking?:Vec):Input {
    assert.ok(canStart(me,kind),[key,id,t,kind].join('/'))
    return { ...(walking ? walk(walking) : {}), action:{kind,dir:orient(dir,flip)} }
  }
  if (key==='wall') {
    // 從下路投過深淵。放鏢後向上移動，把回程線帶過另一人和柱子。
    if (id==='C') {
      if (t===240) return act('throw',right)
      if (t===249) return act('dash',up)
      if (t>=261 && t<278) return walk(up)
      if (t===320) return act('recall',right)
    }
    if (id==='B') return t<7 ? walk(up) : t>=11 && t<86 ? walk(left) : {}
    if (id==='D') return t>=22 && t<109 ? walk(down) : t>=115 && t<213 ? walk(left) : {}
    return {}
  }
  if (id==='A' && t===201) return act('throw',down)
  if (key==='tie') {
    if (id!=='B' && id!=='C') return {}
    // 兩人走到下橋同一高度，中心分別離投擲線 0.42 m。
    if (t<10 || (t>=180 && t<193)) return walk(up)
    if (id==='C') return t>=15 && t<78 ? walk({x:-0.08,y:0}) : {}
    if (t>=15 && t<169) return walk(left)
    return t===175 || t===176 ? walk({x:-0.07,y:0}) : {}
  }
  if (id==='C' && t<21 && key!=='back') return walk(up)
  if (key==='trade') return id==='C' && t===201 ? act('throw',up) : {}
  if (id==='D') {
    if (t<15) return walk(down)
    if (key==='guard' && t===263) return act('slash',down,left)
    const wait = key==='back' ? 40 : 0
    if (t>=19 && t<270+wait && (t<60 || t>=137+wait)) return walk(left)
  }
  if (key==='back') return {}
  if (id==='B') {
    if (key==='counter' && t===274) return act('slash',up,left)
    if (key==='intercept' && t===271) return act('slash',down,left)
    if (t>=22 && t<109) return walk(up)
    if (t>=115 && t<275) return walk(left)
  }
  if (id==='A') {
    if (t===257 && key!=='omit') return act('kick',down)
    if (t===277 && canStart(me,'throw')) return act('throw',down)
  }
  return {}
}

const json = (value:unknown) => JSON.stringify(value)
function run(key:Script, flip:boolean) {
  const initial = () => createTerrain(seed,map,4,key==='drop'?'drop':'return')
  let s = initial()
  const frames:Frame[]=[], changes:[number,Frame][]=[], events:Event[][]=[], states=[s]
  const limit = key==='wall' ? 365 : key==='back' ? 310 : 300
  while (!s.result && s.tick<limit) {
    const input:Partial<Frame>={}
    for (const p of s.players) if (!p.dead) input[p.id]=decide(key,flip,view(s,p.id))
    const n=step(s,input)
    for (const id of seats) if (input[id]?.action) {
      assert.ok(n.events.some(e=>e.type==='action' && e.id===id && e.kind===input[id]!.action!.kind))
    }
    if (json(n.frame)!==json(frames.at(-1))) changes.push([s.tick,n.frame])
    frames.push(n.frame)
    events.push(n.events)
    s=n.state
    states.push(s)
  }
  const full=recordReplay(s,frames), {frames:_,...header}=full
  const packed={...header,ticks:s.tick,result:s.result,changes}
  for (const source of [full,packed]) {
    const r=expand(JSON.parse(json(source)))
    const rebuilt=replay(r)
    assert.equal(json(rebuilt.state),json(s))
    assert.equal(json(rebuilt.events),json(events))
    const timeline=replayTimeline(r)
    let current=initial()
    assert.equal(json(timeline[0]),json({view:snapshot(current),events:[]}))
    for (const [i,f] of r.frames.entries()) {
      const n=step(current,f)
      assert.equal(json(n.state),json(states[i+1]))
      assert.equal(json(n.events),json(events[i]))
      assert.equal(json(timeline[i+1]),json({view:snapshot(n.state),events:n.events}))
      current=n.state
    }
  }
  // 半轉會交換同刻不同席位的事件順序，依角色分列比較，並列命中仍是同一個事件。
  const moments=seats.map(id=>events.flatMap((batch,i)=>batch.flatMap(e=>{
    if (!('id' in e) || role(e.id,flip)!==id) return []
    const detail=e.type==='impact' ? e.phase+'-'+e.targets.map(x=>role(x,flip)).sort().join('') :
      e.type==='death' ? e.cause : e.type==='action' ? e.kind : e.type==='land' ? e.how : ''
    return [[i+1,id,e.type,detail].filter(Boolean).join(' ')]
  })))
  return {packed,moments,winner:s.result?.winner && role(s.result.winner,flip)}
}

const folder=new URL('../trials/return/combat/',import.meta.url)
const examples=scripts.map(key=>{
  const a=run(key,false), b=run(key,true)
  assert.deepEqual(a.moments,b.moments)
  assert.equal(a.winner,b.winner)
  assert.equal(a.packed.ticks,b.packed.ticks)
  console.log(key,a.packed.ticks,a.winner??'片段',a.moments.flat().join(' / '))
  return {key,record:a.packed}
})
if (process.argv.includes('--write')) mkdirSync(folder,{recursive:true})
for (const {key,record} of examples) {
  const file=new URL(key+'.json',folder)
  if (process.argv.includes('--write')) writeFileSync(file,json(record)+'\n')
  if (process.argv.includes('--check')) assert.equal(readFileSync(file,'utf8').trim(),json(record),key)
}
