// 完整抽查放在獨立指令，CI 的小型反例見 terrain.test.ts。
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createTerrain, getTerrain, settings as c, step, terrainIds, terrainVersion, terrainVersion2, newTerrainIds,
  type Vec, type TerrainId, type Capsule, type Event } from '../index.ts'
import { add, bounds, crossesVoid, dist, dot, launchPreview, length, preview, scale, slide, sub, unit, wall } from '../core/geometry.ts'
import { canPickUp, canStand, nearestStand, recoveryPath } from '../core/recovery.ts'
import { fly } from '../core/combat.ts'
import { shotPreview } from '../ui/projection.ts'

const eps=1e-8
// --new 以分離的種子和輸出重用全套斷言，原四圖資料與既有重跑指令維持不變。
const extended=process.argv.includes('--new')
const cross=(a: Vec,b: Vec)=>a.x*b.y-b.x*a.y
// 與核心解二次根分開驗。兩線段若不相交，最近距離出現在至少一個端點。
function pointToLine(p: Vec,a: Vec,b: Vec) {
  const d=sub(b,a), offset=sub(p,a)
  const t=dot(offset,d)/(dot(d,d)||1)
  return t<=0?dist(p,a):t>=1?dist(p,b):Math.abs(cross(offset,d))/length(d)
}
function segmentGap(p: Vec,q: Vec,{a,b,r}: Capsule) {
  const u=sub(q,p), v=sub(b,a), e=sub(a,p), det=cross(u,v)
  if(det) {
    const t=cross(e,v)/det,s=cross(e,u)/det
    if(t>=0 && t<=1 && s>=0 && s<=1) return -r
  }
  return Math.min(pointToLine(a,p,q),pointToLine(b,p,q),pointToLine(p,a,b),pointToLine(q,a,b))-r
}
function gap(id: TerrainId,p: Vec,q: Vec=p) {
  return Math.min(...getTerrain(id).walls.map(w=>segmentGap(p,q,w)))
}
function segment(id: TerrainId,a: Vec,b: Vec,r: number) {
  assert.ok(gap(id,a,b)>=r-eps,JSON.stringify({id,a,b,r,gap:gap(id,a,b)}))
}
function banks(id: TerrainId,tick: number) {
  const size=bounds(tick,id), map=getTerrain(id)
  let drops=0, returned=0, detours=0, longest=0
  function check(pos: Vec) {
    if(gap(id,pos)<c.blade-1e-9) return
    drops++
    const to=nearestStand(pos,size,id)
    assert.ok(canStand(to,size,id))
    const path=recoveryPath(pos,size,id)
    assert.equal(!!path,dist(to,pos)>c.shoreReach+1e-9)
    assert.ok(canPickUp(to,path?.at(-1)??pos,extended?terrainVersion2:terrainVersion,id))
    if (!path) return
    assert.deepEqual(path[0],pos)
    assert.deepEqual(path.at(-1),to)
    returned++
    if(path.length>2) detours++
    longest=Math.max(longest,path.length)
    for(let i=1;i<path.length;i++) segment(id,path[i-1]!,path[i]!,c.blade)
  }
  // 場外一整個射程、牆面相切、四個切角和坑邊各自取樣。
  for(let x=-68;x<=68;x++) for(let y=-54;y<=54;y++) check({x:x/4,y:y/4})
  for(const {a,b,r} of map.walls) {
    for(const end of [a,b]) for(let i=0;i<128;i++) {
      check(add(end,{x:Math.cos(Math.PI*i/64),y:Math.sin(Math.PI*i/64)},r+c.blade))
    }
    const d=unit(sub(b,a))
    for(let i=0;i<=20;i++) for(const sign of [-1,1]) {
      check(add(add(a,sub(b,a),i/20),{x:-d.y,y:d.x},sign*(r+c.blade)))
    }
  }
  return {drops,returned,detours,longest}
}

function physical(id: TerrainId,seats:2|4,tick: number,seed: number,samples: number) {
  let rng=seed
  function random() {
    rng=(Math.imul(rng,1664525)+1013904223)>>>0
    return rng/2**32
  }
  const size=bounds(tick,id), final=bounds(tick+c.duration,id)
  const targets:Vec[]=[]
  for(let x=-final.x+0.25;x<final.x;x+=0.75) for(let y=-final.y+0.25;y<final.y;y+=0.75) {
    if(canStand({x,y},final,id)) targets.push({x,y})
  }
  const stats={safe:0,fix:0,fall:0,collapse:0,slides:0,dashError:0,kicks:0,kickFalls:0,bodies:0,
    rays:0,rayHits:0,launches:0,launchError:0,wallShots:0,shotError:0}
  for(let i=0;i<samples;i++) {
    const pos={x:(2*random()-1)*size.x,y:(2*random()-1)*size.y}
    const theta=random()*2*Math.PI,dir={x:Math.cos(theta),y:Math.sin(theta)}
    if(!canStand(pos,size,id)) continue
    // 用獨立線段判定驗證去程、斬踢、角色的第一撞與擦過情況。
    for(const r of [0,c.blade,c.radius]) {
      const d=scale(dir,c.range), end=add(pos,d), hit=wall(pos,d,r,id)
      const nearest=gap(id,pos,end)
      if(nearest<r-eps) assert.ok(hit.time<=1)
      if(nearest>r+eps) assert.equal(hit.time,Infinity)
      stats.rays++
      if(hit.center) {
        const contact=add(pos,d,hit.time)
        assert.ok(Math.abs(gap(id,contact)-r)<eps)
        segment(id,pos,contact,r)
        stats.rayHits++
      }
    }
    const expected=preview(pos,dir,tick,id)
    const others:Vec[]=[]
    for(const q of targets) {
      if(expected.path.every(p=>dist(p,q)>1.6) && others.every(p=>dist(p,q)>0.8)) others.push(q)
      if(others.length===seats-1) break
    }
    assert.equal(others.length,seats-1)
    const begin=()=>{
      const s=createTerrain(seed,id,seats,extended && seats===4?'return':undefined)
      s.tick=tick
      s.players[0].pos=pos
      for(const [i,q] of others.entries()) s.players[i+1]!.pos=q
      return s
    }
    let s=begin()
    for(let j=0;j<c.duration && !s.result && !s.players[0].dead;j++) s=step(s,j?{}:{A:{action:{kind:'dash',dir}}}).state
    const reason=s.players[0].dead??s.result?.reason
    assert.equal(!!reason,expected.how==='fall')
    assert.ok(!s.result || ['fall','collapse'].includes(s.result.reason))
    stats[reason==='collapse'?'collapse':expected.how]++
    stats.dashError=Math.max(stats.dashError,dist(s.players[0].pos,expected.pos))
    assert.ok(stats.dashError<eps)
    if(!reason) assert.ok(canStand(s.players[0].pos,final,id))
    let prior=pos
    for(const q of expected.path) {
      segment(id,prior,q,c.radius)
      prior=q
    }
    if(expected.path.length>c.duration+1) stats.slides++

    // 同狀態固定移動與瞄準，不讓對手干預前搖或碰到去程鏢。
    s=begin()
    s.players[0].vel=scale(dir,c.run*random())
    const aim={x:-dir.y,y:dir.x}
    const launch=launchPreview(s.players[0],dir,tick,s.brake,id)
    for(let j=0;j<c.windup && !s.result && !s.players[0].dead;j++) {
      s=step(s,{A:{move:dir,action:j?undefined:{kind:'throw',dir:aim}}}).state
    }
    assert.equal(launch.fall,!!s.result || !!s.players[0].dead)
    if(!launch.fall) {
      const p=s.players[0]
      assert.equal(p.blade.phase,'out')
      stats.launches++
      stats.launchError=Math.max(stats.launchError,dist(launch.pos,p.pos))
      const shot=shotPreview(launch.pos,aim,id)
      const events:Event[]=[]
      for(let j=0;j<c.outgoing && p.blade.phase==='out';j++) {
        fly(p,[p],new Map([[p.id,p.pos]]),events,id,s.trial?.radius,undefined,s.series)
      }
      assert.equal(events.some(e=>e.type==='wall'),shot.blocked)
      if(shot.blocked) stats.wallShots++
      stats.shotError=Math.max(stats.shotError,dist(p.blade.pos,shot.end))
      assert.ok(stats.launchError<eps && stats.shotError<eps)
    }
    const victim=add(pos,dir,0.95)
    if(!canStand(victim,size,id)||wall(pos,sub(victim,pos),0,id).time<=1 ||
      others.slice(1).some(q=>pointToLine(q,pos,add(pos,dir,3))<1.65)) continue
    s=begin()
    const [a,b]=s.players
    a.blade.phase='down'
    b.pos=victim
    prior=victim
    let loss=false
    for(const end of slide(victim,scale(unit(sub(victim,pos)),c.force),id)) {
      segment(id,prior,end,c.radius)
      if(crossesVoid(prior,end,size,id)) loss=true
      prior=end
    }
    const kick=step(s,{A:{action:{kind:'kick',dir}}})
    assert.ok(kick.events.some(e=>e.type==='push' && e.id==='A'))
    assert.equal(kick.events.some(e=>e.type==='death' && e.id==='B' && e.cause==='kick'),loss)
    stats.kicks++
    if(loss) stats.kickFalls++
    b.pos=add(pos,dir,c.radius*2)
    if(!canStand(b.pos,size,id)||crossesVoid(pos,b.pos,size,id)) continue
    a.vel=scale(dir,c.run)
    b.vel=scale(dir,-c.run)
    const pair=step(s,{A:{move:dir},B:{move:scale(dir,-1)}}).state.players
    assert.ok(dist(pair[0].pos,pair[1].pos)>=c.radius*2-1e-7)
    for(const p of pair) segment(id,p.pos,p.pos,c.radius)
    stats.bodies++
  }
  return {seats,tick,seed,samples,...stats}
}

const rows=(extended?newTerrainIds:terrainIds).flatMap((id,k)=>getTerrain(id).stages.map(({tick},i)=>{
  const seed=(extended?7414100:7212100)+100*k+i
  const movement=getTerrain(id).seats.flatMap(count=>{
    const batches=[physical(id,count,tick,seed,300)]
    if(tick) batches.push(physical(id,count,tick-c.warning,seed+10,180),physical(id,count,tick-6,seed+20,300))
    return batches
  })
  return {id,tick,movement,banks:banks(id,tick)}
}))
const all=rows.flatMap(r=>r.movement)
const sum=(key:keyof typeof all[number])=>all.reduce((n,s)=>n+s[key],0)
const max=(key:keyof typeof all[number])=>Math.max(...all.map(s=>s[key]))
const totals={drops:rows.reduce((n,r)=>n+r.banks.drops,0),detours:rows.reduce((n,r)=>n+r.banks.detours,0),
  rays:sum('rays'),rayHits:sum('rayHits'),slides:sum('slides'),safe:sum('safe'),fix:sum('fix'),
  fall:sum('fall'),collapse:sum('collapse'),kicks:sum('kicks'),kickFalls:sum('kickFalls'),bodies:sum('bodies'),
  launches:sum('launches'),wallShots:sum('wallShots'),dashError:max('dashError'),
  launchError:max('launchError'),shotError:max('shotError')}
const output=new URL(extended?'../trials/return/physics.json':'../trials/terrain/physics.json',import.meta.url)
const data=JSON.stringify({totals,rows},null,2)+'\n'
if(process.argv.includes('--write')) writeFileSync(output,data)
if(process.argv.includes('--check')) assert.equal(data,readFileSync(output,'utf8').replaceAll('\r',''))
console.log(totals)
