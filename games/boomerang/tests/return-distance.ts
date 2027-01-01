// 從原生起點走到第 2700 刻。合成操作只看當下公開位置與冷卻，不寫入站位或跳刻。
import assert from 'node:assert/strict'
import { bounds, canStart, createTerrain, getTerrain, limit, newTerrainIds, preview,
  settings, snapshot, step, warning, type Event, type Fighter, type Frame,
  type HitRule, type Input, type NewTerrainId, type State, type Vec } from '../index.ts'
import { dist } from '../core/geometry.ts'
import { canStand } from '../core/recovery.ts'
import { skyRegion } from '../core/sky.ts'
import { checkScene } from './return-replay.ts'

type Instruction = { axis:'x'|'y', target:number } | { dash:number } | { wait:number }
const x = (target:number):Instruction=>({axis:'x',target})
const y = (target:number):Instruction=>({axis:'y',target})
const dash = (direction:number):Instruction=>({dash:direction})
const wait = (tick:number):Instruction=>({wait:tick})

function route(id:NewTerrainId,count:number,p:Fighter):Instruction[] {
  const side=Math.sign(p.pos.x), row=Math.sign(p.pos.y)
  if (id==='sky-1') {
    if (count===2) {
      // A 由左岸上島，移向島的另一頭，在衝刺一恢復時跨到右岸。末圈前再回中島。
      return p.id==='A' ? [x(-4.5),dash(1),x(1.5),dash(1),wait(2400),dash(-1)] : [y(-1.2),x(4.6)]
    }
    // 對角兩席走上下端直跨，收到倒數第二次預警時內撤，最後一次再退到中央高度。
    return side===row ? [y(row*4.9),x(side*1.5),dash(-side),x(-side*4.6),
      wait(2160),y(row*4.25),wait(2400),y(row*1.7)] :
      [y(row*0.9),x(side*4.5),wait(2400),dash(-side)]
  }
  if (count===2) return p.id==='A' ? [x(-1.5),dash(1),wait(2400),dash(-1)] : [x(2),y(-2)]
  return side===row ? [x(side*1.8),y(row*1.65)] :
    [y(row*2.35),dash(-side),x(side*2.2),y(row*1.7)]
}

function nextInput(p:Fighter,tick:number,path:Instruction[]):Input {
  if (p.dash) return {}
  while (path.length) {
    const head=path[0]!
    if ('wait' in head) {
      if (tick<head.wait) return {}
    } else if ('dash' in head) {
      if (!canStart(p,'dash')) return {}
      path.shift()
      return {action:{kind:'dash',dir:{x:head.dash,y:0}}}
    } else {
      const d=head.target-p.pos[head.axis]
      if (Math.abs(d)>0.12) return {move:head.axis==='x'?{x:Math.sign(d),y:0}:{x:0,y:Math.sign(d)}}
      // 轉角先煞停，隔刻才沿下一軸移動。
      if (p.vel.x || p.vel.y) return {}
    }
    path.shift()
  }
  return {}
}

function run(id:NewTerrainId,count:2|4,rule?:HitRule) {
  const init=()=>createTerrain(8141000,id,count,rule)
  let s=init()
  const states:State[]=[s], frames:Frame[]=[], history:Event[][]=[]
  const paths=new Map(s.players.map(p=>[p.id,route(id,count,p)]))
  const landings=new Map<string,Vec>()
  const milestones:string[]=[], crossings:string[]=[], starts:number[]=[]
  while (!s.result) {
    const world=snapshot(s)
    const input:Partial<Frame>={}
    for (const p of world.players) {
      const operation=nextInput(p,world.tick,paths.get(p.id)!)
      input[p.id]=operation
      if (operation.action) {
        const prediction=preview(p.pos,operation.action.dir,s.tick,id)
        assert.equal(prediction.how,'safe')
        landings.set(p.id,prediction.pos)
        if (p.id==='A') starts.push(s.tick+1)
        if (id==='sky-1') {
          const from=skyRegion(p.pos),to=skyRegion(prediction.pos)
          assert.ok(from && to && from!==to)
          crossings.push(p.id+' '+from+'→'+to+'@'+(s.tick+1))
        }
      }
    }
    const n=step(s,input)
    frames.push(n.frame)
    history.push(n.events)
    s=n.state
    states.push(s)
    for (const p of s.players) {
      if (!p.dash) assert.ok(canStand(p.pos,bounds(s.tick,id),id),JSON.stringify({id,tick:s.tick,p}))
      assert.ok(!p.dead)
    }
    for (const e of n.events) {
      if (e.type==='warning' || e.type==='shrink') milestones.push(e.type+'@'+e.tick)
      if (e.type==='land') {
        const p=s.players.find(q=>q.id===e.id)!
        assert.equal(e.how,'safe')
        assert.ok(dist(landings.get(e.id)!,p.pos)<1e-10)
        landings.delete(e.id)
      }
    }
    const next=getTerrain(id).stages.find(r=>r.tick>s.tick && r.tick<=s.tick+settings.warning)
    assert.equal(warning(s.tick,id),next)
    assert.ok(s.tick<=limit)
  }
  assert.equal(s.tick,2700)
  assert.deepEqual(s.result,{winner:null,reason:'time',deaths:[]})
  assert.equal(landings.size,0)
  assert.ok([...paths.values()].every(path=>!path.length))
  assert.deepEqual(milestones,[1200,1800,2280,2520].flatMap(t=>['warning@'+(t-120),'shrink@'+t]))
  if (id==='sky-1') {
    if (count===2) assert.equal(starts[1]!-starts[0]!,150)
    assert.equal(s.players.filter(p=>skyRegion(p.pos)==='center').length,count===2?1:2)
  }
  const name='long-'+id+'-'+(rule??'duel')
  const changes=checkScene(name,init,states,frames,history)
  console.log(name,s.tick,s.result.reason,changes,'次輸入變更',crossings.join(' '))
}
for (const id of newTerrainIds) {
  run(id,2)
  run(id,4,'drop')
  run(id,4,'return')
}
