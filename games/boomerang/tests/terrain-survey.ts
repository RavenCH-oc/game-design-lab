import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { gameInfo, settings as c } from '../core/config.ts'
import { radii } from '../core/contact.ts'
import { preview } from '../core/geometry.ts'
import { terrains } from '../core/layouts.ts'
import { turnAfter } from '../core/series.ts'
import { isTerrainId, outline, terrainIds, terrainVersion, type TerrainId, type Pit, type Stage } from '../core/terrain.ts'
import type { Vec } from '../core/types.ts'
import { terrainFit } from '../ui/projection.ts'
import { cases, type Case, type Shape } from './terrain-survey-cases.ts'
import { verifyGrid, walkGates } from './terrain-survey-check.ts'
import { gateCases, gateMetrics } from './terrain-survey-gates.ts'
import { blocked, clear, contacts, flood, midline, obstacles, opposite, pitCrossing, round, spacing } from './terrain-survey-geometry.ts'

// 線性去程速度取每刻中點積分。只計有機會在實牆之前按下折返的幾何條件。
const mean = c.range*gameInfo.hz/c.outgoing
const turnDistance = (c.launch + (mean-c.launch)*turnAfter/c.outgoing)*turnAfter/gameInfo.hz
const safePad = 0.15
const area = (b: Stage) => 4*b.x*b.y - 2*(b.cut ?? 0)**2
const diagonal = (b: Stage) => b.x+b.y-(b.cut ?? 0)
function pitArea(h: Pit, b: Stage) {
  const x = Math.min(h.right,b.x), y = Math.min(h.bottom,b.y)
  const u = Math.max(h.left,-b.x), v = Math.max(h.top,-b.y)
  if (u>=x || v>=y) return 0
  // 這批候選的坑邊只會裁到平直外岸。若新增跨切角的坑，須先改面積算法。
  assert(Math.max(x,-u)+Math.max(y,-v) <= diagonal(b)+1e-9)
  return (x-u)*(y-v)
}

function spawn(s: Shape, start: Vec, group: boolean) {
  const b = s.stages[0]!, points = [opposite(start), start]
  if (group) points.push({x:-start.x,y:start.y}, {x:start.x,y:-start.y})
  const radius = group ? radii.A : radii.B
  const seats = points.map(p => {
    const safe = clear(s,b,p)
    let walk = 0, jump = 0
    // 以 32 方向試探直線 3 m，滑牆及衝刺落點修正另交核心檢查。
    if (safe) for (let i=0; i<32; i++) {
      const a = i*Math.PI/16
      const q = { x:p.x+c.dash*Math.cos(a), y:p.y+c.dash*Math.sin(a) }
      if (!clear(s,b,q) || blocked(s,p,q,c.radius)) continue
      if (pitCrossing(s,p,q)) jump++
      else walk++
    }
    return { safe, walk, jump }
  })
  const pairs = points.flatMap((p,i) => points.slice(i+1).map(q => {
    const d = Math.hypot(q.x-p.x,q.y-p.y)
    const line = !blocked(s,p,q,c.blade)
    return { distance:round(d), line, inRange:line && d<=c.range+radius }
  }))
  return { seats, nearest:Math.min(...pairs.map(pair => pair.distance)), pairs }
}

function shots(s: Shape) {
  const b = s.stages[0]!
  let samples=0, wallEarly=0, turnBeforeWall=0, clearRun=0, oppositeTargets=0, acrossPit=0
  for (let i=-Math.floor(b.y*10); i<=b.y*10; i++) for (let x=0.5; x<=c.starts.duel.x; x+=0.5) {
    const p = { x, y:i/10 }, q = { x:-x, y:i/10 }
    if (!clear(s,b,p)) continue
    samples++
    if (blocked(s,p,{x:p.x-turnDistance,y:p.y},c.blade)) wallEarly++
    else if (blocked(s,p,{x:p.x-c.range,y:p.y},c.blade)) turnBeforeWall++
    else clearRun++
    if (2*x<=c.range && clear(s,b,q) && !blocked(s,p,q,c.blade)) {
      oppositeTargets++
      if (pitCrossing(s,p,q)) acrossPit++
    }
  }
  return { samples, wallEarly, turnBeforeWall, clearRun, oppositeTargets, acrossPit }
}

function gap(s: Shape, h: Pit, vertical: boolean, code: string) {
  const b = s.stages[0]!
  const lo = vertical ? h.top : h.left, hi = vertical ? h.bottom : h.right
  const cross = vertical ? (h.left+h.right)/2 : (Math.max(-b.y,h.top)+Math.min(b.y,h.bottom))/2
  const p = (u: number) => vertical ? {x:cross,y:u} : {x:u,y:cross}
  if (!clear(s,b,p(lo)) || !clear(s,b,p(hi))) return null
  // 每隔 0.05 m 測一次垂直過岸。向前修正只在鏢主可直達對岸且尚未越過對岸時才計。
  let direct=0, fixed=0
  const checked = isTerrainId(code) ? {safe:0,fix:0,fall:0,short:0} : null
  for (let i=0; i<=20*c.dash; i++) {
    const a = lo - i/20, end = a+c.dash
    if (!clear(s,b,p(a))) continue
    if (checked && isTerrainId(code)) {
      const {pos,how}=preview(p(a),vertical ? {x:0,y:1} : {x:1,y:0},0,code)
      if (how!=='fall' && (vertical?pos.y:pos.x)<hi-1e-9) checked.short++
      else checked[how]++
    }
    if (blocked(s,p(a),p(Math.max(end,hi)),c.radius)) continue
    if (end>=hi-1e-9 && clear(s,b,p(end))) direct++
    else if (end<hi && hi-end<=c.dash*c.grace+1e-9) fixed++
  }
  if (checked) assert(checked.safe===direct && checked.fix===fixed)
  return { width:round(hi-lo), idealMargin:round(c.dash*(1+c.grace)-(hi-lo)), direct, fixed, checked }
}

function phone(field: Stage, portrait: boolean, four = false) {
  // 沿用 projection3d.mjs 的兩種預留區，所有配置用同一個白模鏡頭比較尺度。
  const area = portrait ? {x:7,y:four?117:95,width:346,height:four?449:471} :
    {x:119,y:6,width:458,height:346}
  const { zoom, tilt } = terrainFit(area,true,portrait,field)
  return { zoom: round(zoom), minBodyPx:round(Math.min(1,tilt)*zoom*2*c.radius) }
}

function geometry({code,change,shape:s}: Case) {
  const { stages, holes, walls } = s
  function inverse(a:Vec,b:Vec) { return a.x===-b.x && a.y===-b.y }
  assert(walls.every(w => w.r>=0.25 && walls.some(v => w.r===v.r &&
    ((inverse(w.a,v.a) && inverse(w.b,v.b)) || (inverse(w.a,v.b) && inverse(w.b,v.a))))),code)
  assert(holes.every(h => holes.some(k => h.left===-k.right && h.right===-k.left &&
    h.top===-k.bottom && h.bottom===-k.top)),code)
  const first = stages[0]!
  const royale = spawn(s,s.royale,true)
  const nested = stages.length===c.stages.length && stages.every((b,i) => {
    const older = stages[Math.max(0,i-1)]!
    return b.tick===c.stages[i]!.tick && outline(b).every(p =>
      Math.abs(p.x)<=older.x && Math.abs(p.y)<=older.y && Math.abs(p.x)+Math.abs(p.y)<=diagonal(older)+1e-9)
  })
  const { disjoint, separation } = obstacles(s)
  const shells = stages.map(b => ({
    tick:b.tick, components:flood(s,b,0), padded:flood(s,b,safePad),
    midline:midline(s,b), rimArcs:contacts(s,b),
  }))
  const legal = royale.seats.every(p => p.safe)
  const connected = shells.every(row => row.components.length===1)
  const robust = shells.every(row => row.padded.length===1)
  const uncut = shells.every(row => row.rimArcs.every(n => n<2))
  const pass = nested && disjoint && legal && connected && robust && uncut
  const pitPercent = round(holes.reduce((total,h) => total+pitArea(h,first),0)/area(first)*100)
  return { code, change, pass, legal, nested, disjoint, separation, connected, robust, uncut, pitPercent,
    royale, shells, phone:{royale:phone(first,true,true),wide:phone(first,false)} }
}

function survey(candidate: Case) {
  const s=candidate.shape, first=s.stages[0]!, base = geometry(candidate)
  const duel = spawn(s,s.duel,false), legal = base.legal && duel.seats.every(p => p.safe)
  const approaches = legal ? [midline(s,first,opposite(s.duel)),midline(s,first,s.duel)] : []
  return { ...base, pass:base.pass && legal, legal, duel,
    approaches, shots:shots(s), gaps:s.holes.map(h => ({
      x:gap(s,h,false,candidate.code),y:gap(s,h,true,candidate.code),
    })),
    phone:{duel:phone(first,true),...base.phone}, shape:s,
  }
}

// 只在入圍後加做。由 0 到一個角色半徑，每公分量一次，全列出額外分離的格點。
function pressure(s: Shape) {
  const splits: { tick:number, cm:number, components:number[] }[] = []
  for (const b of s.stages) for (let cm=0; cm<=100*c.radius; cm++) {
    const components = flood(s,b,cm/100)
    if (components.length!==1) splits.push({ tick:b.tick, cm, components })
  }
  return splits
}
const rows = cases.map(survey)
function compare(code:string, id:TerrainId) {
  const prior = rows.find(r=>r.code===code)!
  const {name,duel,royale,stages,holes,walls} = terrains[id]
  const result = survey({code:id,change:name,shape:{duel,royale,stages,holes,walls}})
  const before = pressure(prior.shape), after = pressure(result.shape)
  assert(prior.pass && result.pass && before.length && !after.length,id)
  assert(result.approaches.every(runs => runs.length>=2),id)
  assert(result.royale.pairs.every(p => !p.inRange),id)
  console.log(id, '安全距離檢查分離次數', before.length, '→',after.length)
  return { code, before, after, result }
}
const selected = [compare('C1','castle-1'), compare('B1','bridges-1'), compare('A1','altar-1')]
const gates = gateCases.map(candidate => {
  const s = candidate.shape, base = geometry(candidate)
  const { royale, stages, walls, holes } = s
  const metrics = gateMetrics(s,safePad), splits = pressure(s)
  const pass = base.pass && !splits.length && metrics.cross && metrics.shield && metrics.free && metrics.options
  return { ...base, pass, metrics, splits, shape:{ royale, stages, walls, holes } }
})
const choice = gates.filter(r=>r.pass).sort((a,b) =>
  a.metrics.maxDelta! - b.metrics.maxDelta! || b.phone.royale.minBodyPx - a.phone.royale.minBodyPx)[0]!
const { royale, stages, walls, holes, seats } = terrains['outpost-1']
assert.deepEqual(seats,[4])
assert.deepEqual(choice.shape,{royale,stages,walls,holes})
// 本份歷史資料的連通條件是全圖可步行。新圖另驗步行與需冷卻的衝刺，不改這四圖的任何門檻。
assert.deepEqual(terrainIds,['castle-1','bridges-1','altar-1','outpost-1'])
const grids = terrainIds.map(id => ({id,...verifyGrid(id)}))
const routes = [walkGates(choice.metrics,'middle',true),walkGates(choice.metrics,'rim',true),
  walkGates(choice.metrics,'rim',false)]
const report = { terrainVersion, spacing, safePad, turnDistance, rows, selected, gates, outpost:choice.code, grids, routes }
console.table([...rows,...selected.map(r=>r.result)].map(r => ({
  code:r.code, pass:r.pass, legal:r.legal, linked:r.connected, wide:r.robust, rim:r.uncut, pit:r.pitPercent,
  beam:r.duel.pairs[0]?.line, opening:r.royale.pairs.filter(p => p.inRange).length,
  routes:r.approaches[0]?.length, turns:r.shots.turnBeforeWall, over:r.shots.acrossPit,
  body:r.phone.royale.minBodyPx,
})))
console.table(gates.map(r => ({ code:r.code, pass:r.pass, shield:r.metrics.shield, middle:r.metrics.free,
  delta:r.metrics.maxDelta, split:r.splits.length, exposed:r.metrics.initial[0]!.exposed,
  body:r.phone.royale.minBodyPx })))
const file = new URL('../trials/terrain/survey.json', import.meta.url)
if (process.argv.includes('--write') && !process.argv.includes('--check')) {
  const lines = Object.entries(report).map(([key,value]) => {
    const body = Array.isArray(value) ? '[\n    '+value.map(v=>JSON.stringify(v)).join(',\n    ')+'\n  ]' :
      JSON.stringify(value)
    return '  '+JSON.stringify(key)+': '+body
  })
  writeFileSync(file,'{\n'+lines.join(',\n')+'\n}\n')
}
if (process.argv.includes('--check')) {
  assert.deepEqual(JSON.parse(JSON.stringify(report)), JSON.parse(readFileSync(file,'utf8')))
}
