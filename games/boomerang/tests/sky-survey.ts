import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { levels } from '../ai/profiles.ts'
import { canStart, createBot, createTerrain, getTerrain, ground, newTerrainIds, step, terrainVersion2,
  view, type Difficulty, type Stage, type Vec } from '../index.ts'
import { hold } from '../core/actions.ts'
import { dist } from '../core/geometry.ts'
import { skyRegion, type SkyRegion } from '../core/sky.ts'
import { verifyGrid } from './sky-grid.ts'
import { routes, traffic } from './sky-traffic.ts'
import { csv } from './terrain-battles-table.ts'

const [command, ...args] = process.argv.slice(2)
if (args.length || (command && command!=='--write' && command!=='--check')) throw Error('請選 --write 或 --check')
const folder = new URL('../trials/return/geometry/', import.meta.url)
function output(name: string, contents: string) {
  const file = new URL(name,folder)
  if (command==='--check') assert.ok(readFileSync(file,'utf8').replaceAll('\r\n','\n')===contents, name+' 重跑不符')
  if (command==='--write') writeFileSync(file,contents)
}

// 另做定位探索。直接設起點，僅供找卡岸與失足反例，不能當作從出生點開始的自然局。
const locationSeed = 497770101
let rng = locationSeed
const random = () => ((rng=(Math.imul(1664525,rng)+1013904223)>>>0)/4294967296)
function point(region: SkyRegion, size: Vec) {
  for (;;) {
    const p = {x:(random()*2-1)*size.x, y:(random()*2-1)*size.y}
    if (ground(p,size,'sky-1') && skyRegion(p)===region) return p
  }
}

function probe(mode: Difficulty, b: Stage, next: Stage, i: number) {
  const seed = 21000+i, strategy = 83373000+i, start = Math.max(b.tick,100)
  const cap = Math.min(b.tick+800,next.tick-120)
  const bot = createBot(strategy,mode)
  const a = point(i%3===0?'center':'left',b), rival = point(i%3===1?'center':'right',b)
  let s = createTerrain(seed,'sky-1',2)
  s.tick = start
  s.players[0].pos = a
  s.players[1].pos = rival
  for (const p of s.players) hold(p)
  let anchor = a, idle = 0, maxIdle = 0, actions = 0, ownFall = '', reached = 0
  const dashes: number[] = [], lands: string[] = []
  while (!s.result && s.tick<cap) {
    const input = bot(view(s,'A'))
    if (input.action) assert.ok(canStart(s.players[0],input.action.kind))
    const n = step(s,{A:input})
    s = n.state
    const p = s.players[0]
    for (const e of n.events) {
      if (e.type==='action' && e.id==='A') {
        actions++
        if (e.kind==='dash') dashes.push(s.tick)
      }
      if (e.type==='land' && e.id==='A') lands.push([s.tick,e.how,skyRegion(p.pos)??'void'].join('/'))
      if (e.type==='death' && e.id==='A') ownFall = e.fallKind??''
    }
    if (dist(anchor,p.pos)<0.01 && !p.cooldown && !p.stance) maxIdle = Math.max(maxIdle,++idle)
    else { anchor = p.pos; idle = 0 }
    if (!p.dead && !p.dash && skyRegion(p.pos)===skyRegion(rival)) reached = 1
  }
  return { mode,stage:b.tick,i,seed,strategy,start,cap,ax:a.x,ay:a.y,bx:rival.x,by:rival.y,
    end:s.tick,actions,dashes:dashes.join('|'),lands:lands.join('|'),reached,maxIdle,ownFall,
    winner:s.result?.winner??'',reason:s.result?.reason??'cap' }
}

const grid = newTerrainIds.flatMap(id=>getTerrain(id).stages.map(b=>verifyGrid(id,b)))
const examples = ['north-master-A','relay-normal-A','exit-master-B','warning-easy-A','chase-master-A','retreat-master-A']
const movement = routes.flatMap(route=>levels.flatMap(mode=>(['A','B'] as const).map(hero=>{
  const { row,packed } = traffic(route,mode,hero)
  const name = [route,mode,hero].join('-')
  if (examples.includes(name)) output(name+'.json',JSON.stringify(packed)+'\n')
  return row
})))
const stages = getTerrain('sky-1').stages
const positions = levels.flatMap(mode=>stages.slice(0,-1).flatMap((b,j)=>
  Array.from({length:35},(_,i)=>probe(mode,b,stages[j+1]!,i))))
const stats = levels.map(mode=>{
  const sample = positions.filter(r=>r.mode===mode)
  return { mode, n:sample.length, reached:sample.filter(r=>r.reached).length,
    maxIdle:Math.max(...sample.map(r=>r.maxIdle)), noAction:sample.filter(r=>!r.actions).length,
    body:sample.filter(r=>r.ownFall==='body').length, otherFall:sample.filter(r=>r.ownFall && r.ownFall!=='body').length,
    atCap:sample.filter(r=>r.reason==='cap').length }
})
const report = { version:terrainVersion2,grid,controlled:movement.length,examples,locationSeed,stats }
output('traffic.csv',csv(movement))
output('positions.csv',csv(positions))
output('summary.json',JSON.stringify(report,null,2)+'\n')
console.log(JSON.stringify(report))
