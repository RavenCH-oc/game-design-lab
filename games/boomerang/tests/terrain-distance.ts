// 從原生開局走到末圈不同位置，所有輸入都走同一 step。另取一局在末圈投鏢。
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createTerrain, step, recordReplay, replay, snapshot, terrainIds, getTerrain, settings as c,
  type TerrainId, type Vec, type Frame, type State, type Event } from '../index.ts'
import { bounds, dist, inside, scale, sub, unit, wall, warning } from '../core/geometry.ts'
import { canStand } from '../core/recovery.ts'
import { expand } from '../record.ts'
import { shotPreview } from '../ui/projection.ts'

function route(id: TerrainId, group:boolean, pos:Vec) {
  const x=Math.sign(pos.x), y=Math.sign(pos.y)||x
  const via=(a:number,b:number)=>({x:x*a,y:y*b})
  if (id==='outpost-1') return [via(2,1.4)]
  if (id==='castle-1') return group ? [via(1.1,Math.abs(pos.y)),via(1.1,1.1)] :
    [via(4.8,0),via(4.8,2.8),via(1.1,2.8),via(1.1,1.1)]
  if (id==='bridges-1') return group ? [via(2,Math.abs(pos.y)),via(2,1.85)] : [via(2,0)]
  return group ? [via(1.8,Math.abs(pos.y)),via(1.8,2.25)] : [via(3.4,0)]
}
const json=(value:unknown)=>JSON.stringify(value)
function run(id:TerrainId,seats:2|4,outer=false) {
  let s=createTerrain(8212100,id,seats)
  const map=getTerrain(id), frames:Frame[]=[], changes:[number,Frame][]=[]
  const paths=new Map(s.players.map(p=>[p.id,route(id,seats===4,p.pos)]))
  const history:Event[][]=[], states:State[]=[s], milestones:string[]=[]
  let previous='', expected:Vec|undefined
  const actions:string[]=[]
  while(!s.result) {
    const input:Partial<Frame>={}
    const world=snapshot(s)
    for (const {pos,id} of world.players) {
      const path=paths.get(id)!
      const goal=path[0]
      if(!goal) continue
      if(dist(pos,goal)<0.065) path.shift()
      else input[id]={move:scale(unit(sub(goal,pos)),Math.min(1,dist(pos,goal)*6))}
    }
    // 從祭壇左岸向外圈柱的側面投。只在看見鏢已落地後走去拾取。
    if (outer) {
      const a=world.players[0]
      if (world.tick===2520) {
        const angle=224*Math.PI/180
        const dir={x:Math.cos(angle),y:Math.sin(angle)}
        const shot=shotPreview(a.pos,dir,id)
        assert.ok(shot.blocked && !inside(shot.end,bounds(world.tick,id)))
        expected=shot.end
        input.A={action:{kind:'throw',dir}}
      } else if (a.blade.phase==='down') input.A={move:unit(sub(a.blade.pos,a.pos))}
    }
    const n=step(s,input)
    frames.push(n.frame)
    if (json(n.frame)!==previous) changes.push([s.tick,n.frame])
    previous=json(n.frame)
    s=n.state
    states.push(s)
    history.push(n.events)
    for (const p of s.players) assert.ok(canStand(p.pos,bounds(s.tick,id),id))
    for (const e of n.events) {
      if(e.type==='warning'||e.type==='shrink') milestones.push(e.type+'@'+e.tick)
      else if(e.type!=='end') {
        actions.push(e.type+'@'+s.tick)
        if(e.type==='shore') {
          const from=e.path[0]!, to=e.path.at(-1)!
          assert.ok(expected && dist(expected,from)<1e-9)
          assert.ok(canStand(to,bounds(s.tick,id),id))
          assert.ok(e.path.length>2 && wall(from,sub(to,from),c.blade-1e-9,id).time<1)
          for(let i=1;i<e.path.length;i++) {
            const start:Vec=e.path[i-1]!
            assert.equal(wall(start,sub(e.path[i]!,start),c.blade-1e-9,id).time,Infinity)
          }
        }
      }
    }
    const next=map.stages.find(b=>b.tick>s.tick && b.tick<=s.tick+120)
    assert.equal(warning(s.tick,id),next)
    assert.ok(s.tick<=2700)
  }
  assert.ok([...paths.values()].every(p=>!p.length))
  assert.equal(s.tick,2700)
  assert.equal(s.result.reason,'time')
  assert.deepEqual(actions,outer?['action@2521','launch@2529','wall@2540','shore@2540','pickup@2552']:[])
  assert.deepEqual(milestones,map.stages.slice(1).flatMap(b=>['warning@'+(b.tick-120),'shrink@'+b.tick]))
  const full=recordReplay(s,frames), {frames:_,...header}=full
  const packed={...header,ticks:s.tick,result:s.result,changes}
  for(const source of [full,packed]) {
    const r=expand(JSON.parse(json(source)))
    assert.equal(json(replay(r)),json({state:s,events:history}))
    let check=createTerrain(r.seed,id,seats)
    for(const [i,frame] of r.frames.entries()) {
      const m=step(check,frame)
      assert.equal(json(m.state),json(states[i+1]))
      assert.equal(json(m.events),json(history[i]))
      check=m.state
    }
  }
  const file=new URL('../trials/terrain/'+(outer?'outer-':'long-')+id+'-'+seats+'.json',import.meta.url)
  if(process.argv.includes('--write')) writeFileSync(file,json(packed)+'\n')
  if(process.argv.includes('--check')) assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),JSON.parse(json(packed)))
  console.log(id,seats,s.tick,s.result.reason,[...milestones,...actions].join(' '))
}
for(const id of terrainIds) for(const count of getTerrain(id).seats) run(id,count)
run('altar-1',2,true)
