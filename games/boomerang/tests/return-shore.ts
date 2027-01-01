// 深淵上命中。兩個版本都從四席原生出生開始，D 見到離手才衝，其他兩人不動。
import assert from 'node:assert/strict'
import { bounds, createTerrain, ground, newTerrainIds, player,
  settings, snapshot, step, type Event, type Frame, type HitRule, type Impact, type NewTerrainId } from '../index.ts'
import { dist } from '../core/geometry.ts'
import { canStand } from '../core/recovery.ts'
import { checkScene } from './return-replay.ts'

const right={x:1,y:0}, left={x:-1,y:0}, down={x:0,y:1}
function run(id:NewTerrainId,rule:HitRule) {
  const initial=()=>createTerrain(42,id,4,rule)
  let s=initial()
  const frames:Frame[]=[], history:Event[][]=[], states=[s]
  const approach=id==='sky-1'?0:64, ready=approach+(id==='sky-1'?66:55)
  const hit=ready+15, recovery=hit+(rule==='drop'?1:8)
  while (s.tick<ready+30) {
    const t=s.tick, world=snapshot(s)
    const input:Partial<Frame>={}
    if (t<approach) {
      if (t<approach-3) input.A=input.D={move:down}
    } else if (t<ready-3) {
      input.A={move:right}
      input.D={move:left}
    } else if (t===ready) input.A={action:{kind:'throw',dir:right}}
    else if (player(world,'A').blade.phase==='out' && !player(world,'D').cooldown) {
      input.D={action:{kind:'dash',dir:left}}
    }
    const impacts:Impact[]=[]
    const n=step(s,input,[],undefined,impacts)
    frames.push(n.frame)
    history.push(n.events)
    s=n.state
    states.push(s)
    assert.deepEqual(impacts,s.tick===hit?[{type:'impact',id:'A',phase:'out',targets:['D']}]:[])
    if (s.tick===hit) {
      assert.equal(player(s,'D').dead,'out')
      assert.equal(s.players.filter(p=>!p.dead).length,3)
      const blade=player(s,'A').blade
      assert.equal(blade.phase,rule==='drop'?'down':'back')
      assert.equal(n.events.some(e=>e.type==='impact'),rule==='return')
      assert.equal(n.events.some(e=>e.type==='shore'),rule==='drop')
    }
    if (s.tick>=hit) assert.equal(player(s,'A').blade.phase==='held',s.tick>=recovery)
    if (s.tick===recovery) assert.deepEqual(n.events,[{type:rule==='drop'?'pickup':'catch',id:'A'}])
  }
  checkScene('shore-'+id+'-'+rule,initial,states,frames,history)
  return {frames,history,states,hit,recovery}
}

for (const id of newTerrainIds) {
  const drop=run(id,'drop'), back=run(id,'return')
  assert.deepEqual(drop.frames,back.frames)
  const {hit}=drop, size=bounds(hit,id)
  const event=drop.history[hit-1]!.find(e=>e.type==='shore')
  assert.ok(event?.type==='shore')
  const origin=event.path[0]!, bank=event.path.at(-1)!
  assert.equal(ground(origin,size,id),false)
  assert.ok(canStand(bank,size,id) && dist(origin,bank)>settings.shoreReach)
  const blade=player(back.states[hit]!,'A').blade
  assert.equal(blade.age,0)
  assert.deepEqual(blade.pos,origin)
  console.log(id,'命中',hit,'距岸',dist(origin,bank).toFixed(4),'原版拾回',drop.recovery,'B 接回',back.recovery)
}
