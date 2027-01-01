import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createState, mapIds, preview, snapshot, step, type MapId, type Vec } from '../index.ts'
import { dist, dot, sub, unit } from '../core/geometry.ts'
import { Presentation } from '../ui/presentation.ts'
import { shotPreview } from '../ui/projection.ts'
import { recorder } from './guide-canvas.ts'
import { projected, projectionMatrix } from './projection3d.mjs'

const ms = 1000/60, right = {x:1,y:0}, forward = {x:0,y:1}
const angle = (a: Vec,b: Vec) => Math.acos(Math.min(1,Math.max(-1,dot(a,b))))*180/Math.PI
const layouts = ['desktop','landscape','portrait'] as const
type Layout = typeof layouts[number]

function track(mapId: MapId,layout: Layout,mode: 'D+'|'B',fps: number,jitter: boolean) {
  const touch = layout!=='desktop', portrait = layout==='portrait'
  const r = recorder(touch,portrait,true), cam = r.camera
  const image = projected(cam,cam.area.width,cam.area.height)
  const screen = new Presentation()
  let state = createState(132,'duel','C150',mapId), auth=snapshot(state)
  screen.receive(mode,auth,[],0,0)
  r.key(portrait?'KeyD':'KeyS')
  if (touch) {
    r.pointer('throw','down',20,20)
    r.pointer('window','move',portrait?20:100,portrait?-60:20)
  } else r.mouse({x:-4.5,y:5})
  const tasks: {at:number,priority:number,run:()=>void}[] = []
  let last=0
  for (let n=1;n<=40;n++) {
    const time=n*ms
    if (n>=3 && n%2) tasks.push({at:time,priority:1,run:()=>screen.sent((n-1)/2,{move:forward},time)})
    state = step(state,n>=5?{A:{move:forward}}:{}).state
    if (mode==='B'||n%3===0) {
      const sample=snapshot(state)
      const at=last=Math.max(last,time+30+(jitter?[11,-7,4,-12,8][n%5]!:0))
      tasks.push({at,priority:0,run() {
        auth=sample
        screen.receive(mode,auth,[],Math.max(0,Math.floor((n-3)/2)),at)
      }})
    }
  }
  const log = { mapId,layout,mode,fps,jitter,frames:0,rings:0,blocked:0,
    maxRingError:0,maxRelativeJump:0,maxLabelPx:0,maxPathError:0,maxMarkError:0,maxVisualDeg:0,maxFootStep:0 }
  let lastOffset:Vec|undefined, lastFoot:Vec|undefined
  for (let frame=0;frame*1000/fps<620;frame++) {
    const at=frame*1000/fps
    tasks.push({at,priority:2,run() {
      const view=screen.draw(at,auth)
      if (at<300) return
      const g=r.draw(view,auth,screen.localTick,mode==='D+')
      const p=view.players[0], foot=image(p.pos)
      if (lastFoot) log.maxFootStep=Math.max(log.maxFootStep,dist(lastFoot,foot))
      lastFoot=foot
      log.frames++
      const ring=r.arcs.find(x=>x.r===.2)
      if (!ring) return
      log.rings++
      const offset=sub(image(ring.pos),foot)
      const expected=portrait?{x:.75*cam.zoom*cam.tilt,y:0}:{x:0,y:.75*cam.zoom*cam.tilt}
      log.maxRingError=Math.max(log.maxRingError,dist(offset,expected))
      if (lastOffset) log.maxRelativeJump=Math.max(log.maxRelativeJump,dist(offset,lastOffset))
      lastOffset=offset
      const label=r.positions.find(x=>x.text==='你')!
      const lift=(.23*cam.tilt+(portrait?1.24:1.34))*cam.zoom
      log.maxLabelPx=Math.max(log.maxLabelPx,dist(label,{x:foot.x,y:foot.y-lift}))
      const path=r.lines.find(x=>x.dash===.23)!.points
      const expectedShot=shotPreview(g.launch!.pos,g.direction,mapId)
      if (expectedShot.blocked) log.blocked++
      log.maxPathError=Math.max(log.maxPathError,dist(image(path[0]!),image(ring.pos)),
        dist(image(path[1]!),image(expectedShot.end)))
      if (mode==='D+') {
        const mark=r.lines.at(-1)!.points
        const sent=touch?right:unit(sub({x:-4.5,y:5},auth.players[0].pos))
        log.maxMarkError=Math.max(log.maxMarkError,dist(unit(sub(mark[1]!,mark[0]!)),sent))
        log.maxVisualDeg=Math.max(log.maxVisualDeg,angle(unit(sub(path[1]!,path[0]!)),sent))
      }
    }})
  }
  for (const t of tasks.sort((a,b)=>a.at-b.at||a.priority-b.priority)) if (t.at<620) t.run()
  return log
}

function reversed(mapId: MapId, dash: boolean) {
  // 滑鼠落在權威位置和預測腳點之間時，視覺主線與實際送招正好相反。
  const r=recorder(false,false,true)
  const world=snapshot(createState(42,'duel','C150',mapId)), sample=snapshot(world)
  const x=world.players[0].pos.x
  sample.players[0].pos.x+=.24
  const cursor={x:x+.12,y:0}
  r.mouse(cursor)
  if (dash) r.key('KeyQ')
  const guide=r.draw(sample,world)
  const path=r.lines.find(x=>x.dash===(dash ? .14 : .23))!.points
  const visual=unit(sub(path[1]!,path[0]!))
  if (dash) {
    const hint=preview(sample.players[0].pos,guide.dash,0,mapId)
    assert.ok(dist(path.at(-1)!,hint.pos)<1e-9)
  }
  const mark=r.lines.at(-1)!.points
  if (dash) r.key('KeyQ',false)
  else r.mouse(cursor,true)
  const command=r.input.consume().action!
  assert.equal(r.input.consume().action,undefined)
  return { mapId,kind:command.kind,visual:angle(visual,command.dir),white:dist(command.dir,unit(sub(mark[1]!,mark[0]!))) }
}

export function measurements() {
  const data=mapIds.flatMap(mapId=>layouts.flatMap(layout=>
    (['D+','B'] as const).flatMap(mode=>[60,120,240].flatMap(fps=>[false,true].map(j=>track(mapId,layout,mode,fps,j))))))
  const divergence=mapIds.flatMap(id=>[false,true].map(d=>reversed(id,d)))
  return { matrix:projectionMatrix(),divergence,data }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const { matrix,divergence,data }=measurements()
  const group=(mode:'B'|'D+')=>{
    const rows=data.filter(r=>r.mode===mode)
    const max=(key:keyof typeof rows[number])=>Math.max(...rows.map(r=>Number(r[key])))
    return {
      runs:rows.length,frames:rows.reduce((v,r)=>v+r.frames,0),visible:rows.reduce((v,r)=>v+r.rings,0),
      blocked:rows.reduce((v,r)=>v+r.blocked,0),
      maxRingError:max('maxRingError'),maxRelativeJump:max('maxRelativeJump'),maxPathError:max('maxPathError'),
      maxLabelPx:max('maxLabelPx'),maxMarkError:mode==='B'?null:max('maxMarkError'),maxVisualDeg:mode==='B'?null:max('maxVisualDeg'),
      desktopSteps:[60,120,240].map(fps=>({
        fps,maxPxPerFrame:Math.max(...rows.filter(r=>r.fps===fps && r.layout==='desktop').map(r=>r.maxFootStep)),
      })),
    }
  }
  const summary={matrix,DPlus:group('D+'),B:group('B'),divergence}
  const csv=[Object.keys(data[0]!).join(','),...data.map(d=>Object.values(d.mode==='B' ?
    {...d,maxVisualDeg:null,maxMarkError:null} : d).join(','))].join('\n')
  writeFileSync(new URL('../trials/arena/aim3d.csv',import.meta.url),csv+'\n')
  writeFileSync(new URL('../trials/arena/aim3d.json',import.meta.url),JSON.stringify(summary,null,2)+'\n')
  console.log(matrix,summary.DPlus,summary.B)
}
