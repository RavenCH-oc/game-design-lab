// 從 Git 起點讀入原版 fly，其餘模組共用當前版本。直接測單刻接觸順序，不模擬完整對戰。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { fly } from '../core/combat.ts'
import { createTerrain, terrainIds } from '../index.ts'

const base='637f6253ca4f2aac214460979d9c5aa660478b9c'
const source=execFileSync('git',['--no-lazy-fetch','--no-replace-objects','show',base+':games/boomerang/core/combat.ts'],
  {cwd:new URL('../../../',import.meta.url),encoding:'utf8'})
const url=new URL('../core/combat.ts?baseline',import.meta.url).href
const hook=registerHooks({
  load(id,context,next) {
    if (id===url) return {format:'module',source:stripTypeScriptTypes(source),shortCircuit:true}
    return next(id,context)
  }
})
const old=await import(url)
hook.deregister()

let seed=5439201
function random() {
  seed=(Math.imul(seed,1664525)+1013904223)>>>0
  return seed/4294967296
}
function offset(a,r) {
  const t=random()*Math.PI*2
  return {x:a.x+r*Math.cos(t),y:a.y+r*Math.sin(t)}
}
const dir=()=>offset({x:0,y:0},1)
const initial=createTerrain(42,'bridges-1',4), samples={out:0,back:0,harmless:0,catch:0,parry:0,wall:0}
const count=40_000
for (let i=0;i<count;i++) {
  const map=terrainIds[i%4], players=structuredClone(initial.players.slice(0,2+i%3))
  const pos={x:random()*15-7.5,y:random()*9-4.5}, before=new Map()
  const phase=i%8===0?'hover':random()<0.5?'out':'back'
  const age=Math.floor(random()*(phase==='hover'?9:phase==='out'?48:45))
  for (const p of players) {
    p.pos=offset(pos,p.id==='A'?random()*8:random()*1.85)
    before.set(p.id,offset(p.pos,random()*0.25))
    if (p.id!=='A' && random()<0.4) p.stance={kind:'slash',dir:dir(),left:3}
  }
  players[0].blade={phase,age,pos,dir:dir()}
  function trial(fn,rule,radius=0.49,harmless=false) {
    const copy=structuredClone(players), owner=copy[0], events=[]
    if (harmless) owner.blade.harmless=true
    const hit=fn(owner,copy,before,events,map,radius,undefined,undefined,rule)
    return {hit,events,blade:owner.blade}
  }
  const baseline=trial(old.fly)
  assert.deepEqual(trial(fly,i%2?'drop':undefined),baseline)
  const actual=trial(fly,'return')
  assert.deepEqual(actual.hit,baseline.hit)
  if (!actual.hit) assert.deepEqual(actual,baseline)
  else samples[phase]++
  const impact={type:'impact',id:'A',...actual.hit}
  if (phase==='out' && actual.hit) {
    assert.deepEqual(actual.blade,{...baseline.blade,phase:'back',age:0})
    assert.deepEqual(actual.events,[impact])
  }
  if (phase==='back') {
    // 原版傷害半徑設 0 並逐筆排除中心重合，保留牆、刀和接住的正常掃掠半徑。
    const clear=trial(old.fly,undefined,0)
    assert.equal(clear.hit,null)
    if (clear.blade.phase==='back') clear.blade.harmless=true
    assert.deepEqual(trial(fly,'return',0.49,true),clear)
    samples.harmless++
    if (actual.hit) {
      if (clear.events.length) samples[clear.events[0].type]++
      assert.deepEqual(actual.blade,clear.blade)
      assert.deepEqual(actual.events,[impact,...clear.events])
    }
  }
}
assert.deepEqual(samples,{out:7141,back:6806,harmless:17509,catch:174,parry:60,wall:47})
console.log('單刻掃掠與原版相符',count,samples)
