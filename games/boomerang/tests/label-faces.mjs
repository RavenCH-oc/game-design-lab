import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { replayTimeline } from '../core/engine.ts'
import { expand } from '../record.ts'
import { battleFit, screenPoint } from '../ui/projection.ts'
import { separate } from '../ui/labels.ts'
import { measure, overlaps } from './label-metrics.mjs'

const part=process.argv.includes('--special')?'special':'maps'
const predict=process.argv.includes('--estimate')
const folder=new URL('../trials/arena/',import.meta.url)
function samples(edition) {
  const file='labels-'+edition+'-'+part+'.json.gz'
  const fresh=new URL('build/'+file,folder)
  const input=edition==='faces' && existsSync(fresh)?fresh:new URL(file,folder)
  return JSON.parse(gunzipSync(readFileSync(input)))
}
const control=samples('aligned')
const clips=new Map()
function clip({map,group}) {
  const id=part==='maps'?map+'-'+group:group
  if (!clips.has(id)) {
    const url=new URL('../maps/replays/'+id+'.json',folder)
    clips.set(id,replayTimeline(expand(JSON.parse(readFileSync(url,'utf8')))))
  }
  return clips.get(id)
}

function anchors(record,tick) {
  const {projection:area,screen}=record
  const cam=battleFit(area,area.touch,area.portrait), z=cam.zoom
  const depth=screen.startsWith('3d')
  const {view}=clip(record)[tick]
  const points=[]
  for (const p of view.players) {
    if (p.dead || depth && view.result?.deaths.some(d=>d.id===p.id)) continue
    const foot=screenPoint(cam,p.pos)
    points.push({kind:'actor',id:p.id,at:{x:foot.x,y:foot.y-.23*cam.tilt*z}})
    if (p.blade.phase!=='held') points.push({kind:p.blade.phase==='down'?'blade':'flight',id:p.id,at:screenPoint(cam,p.blade.pos)})
  }
  return {points,cam,depth}
}

// 開發時可用控制畫布量到的字寬重算候選，但正式數字以瀏覽器重新繪製為準。
function estimate(record) {
  const frames=record.frames.map((labels,tick)=>{
    const {points,cam,depth}=anchors(record,tick)
    const {area,zoom}=cam
    const items=points.map(({kind,at},i)=>{
      const [text,,,width,height]=labels[i]
      const above=kind!=='actor' ? .56 : !depth ? .88 : cam.portrait ? 1.24 : 1.34
      const top=at.y-above*zoom
      const y=Math.min(area.y+area.height-4,top<area.y+height+2?at.y+above*zoom+height:top)
      const x=Math.max(area.x+width/2+3,Math.min(area.x+area.width-width/2-3,at.x))
      return {text,x,y,width,height,kind,at}
    })
    separate(items,cam,depth)
    return items.map(({text,x,y,width,height})=>[text,+x.toFixed(4),+y.toFixed(4),width,height])
  })
  return {...record,frames}
}

function metrics(records) {
  const totals=measure(records,control,'all').all
  const each={}
  const counts=()=>({names:0,covered:0,own:0,blades:0,obscured:0,nameJumps:0,bladeJumps:0,out:0})
  const all=counts(), worst={}
  let max=0
  const distances=[]
  records.forEach((r,i)=>{
    const {screen,map,group,projection:area}=r
    assert.deepEqual(area,control[i].projection)
    const row=each[screen]??=counts()
    let previous=new Map()
    r.frames.forEach((labels,tick)=>{
      const {points,cam,depth}=anchors(r,tick),z=cam.zoom
      assert.equal(points.length,labels.length)
      const heads=points.filter(p=>p.kind==='actor').map(({at,id})=>
        [id,at.x,at.y-(depth ? .5 : 0)*z+.38*z,.90*z,.76*z])
      const next=new Map()
      let hits=0
      labels.forEach((label,k)=>{
        const {kind,at,id}=points[k], actor=kind==='actor'
        const [,x,y,w,h]=label
        const inc=key=>{row[key]++;all[key]++}
        inc(actor?'names':'blades')
        if (x<area.x+w/2+3-.001 || x>area.x+area.width-w/2-3+.001 ||
          y<area.y+h+2-.001 || y>area.y+area.height-4+.001) inc('out')
        if (heads.some(head=>overlaps([label,head]))) {
          inc(actor?'covered':'obscured')
          if (actor) {
            hits++
            if (heads.some(head=>head[0]===id && overlaps([label,head]))) inc('own')
          }
        }
        const key=id+(actor?'actor':'weapon'), old=previous.get(key)
        if (old!==undefined && Math.abs(y-at.y-old)>1.5*h) inc(actor?'nameJumps':'bladeJumps')
        next.set(key,y-at.y)
        if (actor) distances.push(Math.hypot(x-at.x,y-h/2-at.y))
      })
      previous=next
      if (hits) worst.first??={screen,map,group,tick,hits}
      if (hits>max) { max=hits; worst.most={screen,map,group,tick,hits} }
    })
  })
  distances.sort((a,b)=>a-b)
  return {totals,all,each,worst,p95:distances[Math.floor(.95*distances.length)],max:distances.at(-1)}
}
const prev=metrics(control)
const after=metrics(predict?control.map(estimate):samples('faces'))
console.log({part,predict})
for (const row of [prev,after]) {
  console.log(row.totals,row.all,row.worst,row.p95,row.max)
  console.table(row.each)
}
if (!predict) {
  assert.equal(after.totals.actorDx,0)
  assert.equal(after.totals.airShift,0)
  assert.equal(after.totals.collisions,0)
  assert.equal(after.all.out,0)
  if (part==='maps') {
    assert.ok(after.all.covered<=prev.all.covered/2)
    assert.ok(after.all.obscured<2060)
    for (const key in prev.each) assert.ok(after.each[key].covered<=prev.each[key].covered)
  }
}
