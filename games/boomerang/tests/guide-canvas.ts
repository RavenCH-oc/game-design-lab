import assert from 'node:assert/strict'
import { createState, snapshot, step, type Snapshot, type Vec } from '../index.ts'
import { dist, dot, sub, unit } from '../core/geometry.ts'
import { arena } from '../ui/arena.ts'
import { controls } from '../ui/input.ts'
import { touchDefaults } from '../ui/gesture.ts'
import { Presentation } from '../ui/presentation.ts'
import { battleFit, fit, screenPoint } from '../ui/projection.ts'

// 僅在測試程序提供畫布及輸入事件的最小介面，記錄實際送給前景畫布的世界座標。
const noop = () => {}
export function recorder(touch = false, portrait = false, depth = false, modern = depth) {
  const box = { left:0, top:0, width:portrait ? 360 : 1280, height:portrait ? 800 : 720 }
  const camera = (modern ? battleFit : fit)({ x:0,y:0,...box },touch,portrait)
  const arcs: { pos:Vec,r:number }[] = [], lines: { points:Vec[],width:number,dash:number }[] = []
  const labels:string[] = [], spins:number[] = []
  const positions: { text:string, x:number, y:number }[] = []
  let points: Vec[] = [], dash = 0
  const gradient = () => ({ addColorStop:noop })
  const context = new Proxy({
    createLinearGradient:gradient,createRadialGradient:gradient, measureText:()=>({width:12}),
    beginPath() { points = [] },
    setLineDash(values:number[]) { dash = values[0] ?? 0 },
    lineTo(x:number,y:number) { points.push({x,y}) },
    lineWidth:0,
    stroke() { if (points.length) lines.push({points,width:this.lineWidth,dash}) },
    arc(x:number,y:number,r:number) { arcs.push({ pos:{x,y},r }) },
    fillText(label:string,x:number,y:number) { labels.push(label); positions.push({text:label,x,y}) },
    rotate(angle:number) { spins.push(angle) },
    drawImage() { arcs.length = lines.length = labels.length = spins.length = 0 },
  },{ get:(obj,key)=>Reflect.get(obj,key) ?? noop })
  const handlers = new Map<string,((event:unknown)=>void)[]>()
  const node = (id:string) => ({
    getContext:()=>context, getBoundingClientRect:()=>box, querySelector:()=>({style:{}}),
    classList:{add:noop,remove:noop,toggle:noop,contains:(k:string)=>k==='touch'?touch:portrait},
    style:{setProperty:noop},replaceChildren:noop,setAttribute:noop,
    addEventListener(key:string,listener:(event:unknown)=>void) {
      const name = id+key
      handlers.set(name,[...handlers.get(name) ?? [],listener])
    },
  })
  Object.assign(globalThis,{
    window:node('window'),document:{...node('document'),body:node('body'),getElementById:node,createElement:node},
    ResizeObserver:class { observe() {} }, HTMLSelectElement:class {},
  })
  const fire = (target:string,type:string,data:object) => {
    for (const f of handlers.get(target+type) ?? []) f({ preventDefault:noop,...data })
  }
  const canvas = node('canvas') as unknown as HTMLCanvasElement
  const display = arena(canvas,canvas,modern)
  let world = snapshot(createState(42))
  const input = controls(canvas,()=>world,display.invert,()=>true,touchDefaults,
    {use:noop,submit:noop,gesture:noop,rejected:noop,busy:noop},noop)
  function draw(view:Snapshot,authority=view,localTick=authority.tick,predicted=true,example=false) {
    world = authority
    positions.length = 0
    if (depth) arcs.length = lines.length = labels.length = spins.length = 0
    const options = input.guides(predicted?view:authority,localTick,touch,predicted)
    display.draw(view,{ ...options,depth,example,bounces:{},online:true,trails:false,hitbox:false,canceled:false },[])
    return options
  }
  function pointer(id:string,type:string,x:number,y:number) {
    fire(id,'pointer'+type,{pointerId:2,pointerType:'touch',clientX:x,clientY:y})
  }
  function mouse(pos:Vec,down=false) {
    const point = screenPoint(camera,pos)
    fire('canvas',down?'pointerdown':'pointermove',{pointerType:'mouse',button:0,clientX:point.x,clientY:point.y})
  }
  function mouseButton(type:'down'|'move'|'up',button:number,buttons:number,over=true) {
    const data = {pointerType:'mouse',button,buttons,pointerId:1,clientX:886,clientY:360}
    if (over) fire('canvas','pointer'+type,data)
    if (type!=='down') fire('window','pointer'+type,data)
  }
  return {arcs,lines,labels,positions,spins,draw,input,pointer,mouse,mouseButton,camera,
    key:(code:string,down=true)=>fire('window',down?'keydown':'keyup',{ code }) }
}

const max = (a:number[])=>Math.max(0,...a)
const jumps = (a:number[])=>max(a.slice(1).map((n,i)=>Math.abs(n-a[i]!)))
export function observe(mode:'B'|'D'|'D+',fps:number,jitter:boolean,fixed:boolean) {
  const r = recorder(), screen = new Presentation()
  const target = {x:-4.5,y:5}, move = {x:0,y:1}
  r.key('KeyS')
  if (fixed) {
    r.pointer('throw','down',0,0)
    r.pointer('window','move',80,0)
  } else r.mouse(target)
  let state = createState(42), world = snapshot(state), drawn = world
  screen.receive(mode,world,[],0,0)
  const schedule: {at:number,order:number,run:()=>void}[] = []
  const offset:number[] = [], error:number[] = [], angles:number[] = []
  let changes = 0, visible = false, frames = 0, last = 0, clipped = 0, blocked = 0
  for (let n=1;n<=38;n++) {
    const time = n*1000/60
    if (n>=3 && n%2) schedule.push({ at:time,order:1,run:()=>screen.sent((n-1)/2,{move},time) })
    state = step(state,n>=5 ? {A:{move}} : {}).state
    if (mode==='B' || n%3===0) {
      const w = snapshot(state)
      const at = last = Math.max(last,time+30+(jitter ? [11,-7,4,-12,8][n%5]! : 0))
      schedule.push({at,order:0,run() {
        world = w
        screen.receive(mode,w,[],Math.max(0,Math.floor((n-3)/2)),at)
      }})
    }
  }
  for (let i=0;i*1000/fps<620;i++) {
    const at = i*1000/fps
    schedule.push({at,order:2,run() {
      const view = screen.draw(at,world)
      r.draw(view,world,screen.localTick,mode!=='B')
      drawn = world
      if (at<300) return
      const center = r.arcs.find(a=>a.r===0.53)!.pos, ring = r.arcs.find(a=>a.r===0.2)
      if (frames++ && visible!==!!ring) changes++
      visible = !!ring
      if (!ring) return
      offset.push(ring.pos.y-center.y)
      assert.ok(Math.abs(offset.at(-1)!-0.75)<1e-9)
      const link = r.lines.find(l=>l.width===0.14)!
      assert.deepEqual(link.points,[center,ring.pos])
      const path = r.lines.find(l=>l.dash===0.23)!.points
      assert.deepEqual(path[0],ring.pos)
      if (r.labels.some(t=>/ m$/.test(t))) clipped++
      if (dist(path[0]!,path[1]!)<7.2-1e-8) blocked++
      const dir = unit(sub(path[1]!,path[0]!))
      const sent = fixed ? {x:1,y:0} : unit(sub(target,world.players[0].pos))
      const visual = fixed ? sent : unit(sub(target,center))
      if (mode!=='B') {
        const mark = r.lines.at(-1)!.points
        assert.ok(dist(unit(sub(mark[1]!,mark[0]!)),sent)<1e-9)
      }
      error.push(dist(dir,visual))
      angles.push(Math.acos(Math.min(1,Math.max(-1,dot(dir,sent))))*180/Math.PI)
    }})
  }
  schedule.filter(e=>e.at<620).sort((a,b)=>a.at-b.at || a.order-b.order).forEach(e=>e.run())
  if (fixed) r.pointer('window','up',80,0)
  else r.mouse(target,true)
  const action = r.input.consume().action!
  assert.equal(action.kind,'throw')
  assert.ok(dist(action.dir,fixed?{x:1,y:0}:unit(sub(target,drawn.players[0].pos)))<1e-9)
  assert.equal(r.input.consume().action,undefined)
  return {mode,fps,jitter,fixed,frames,visible:offset.length,changes,clipped,blocked,
    range:Math.max(...offset)-Math.min(...offset),jump:jumps(offset),maxAimError:max(error),maxAngle:max(angles)}
}

export function flight(mode:'B'|'D'|'D+',wall:boolean) {
  const r = recorder(), screen = new Presentation()
  let state = createState(42,wall?'duel':'throw')
  state.players[1].pos.y = 4
  let world = snapshot(state)
  screen.receive(mode,world,[],0,0)
  const phases = new Set<string>()
  let tailError = 0, opposite = 0, freezes = 0, moving = 0, transition = 0, spinJump = 0
  let previous: { phase:string,angle:number,pos:Vec } | undefined
  for (let n=1;n<=140;n++) {
    const next = step(state,n===1?{A:{action:{kind:'throw',dir:{x:1,y:0}}}}:{})
    state = next.state
    if (mode==='B' || !(n%3) || next.events.length) {
      world = snapshot(state)
      screen.receive(mode,world,next.events,0,n*1000/60)
    }
    for (const t of [0,0.5]) {
      const view = screen.draw((n+t)*1000/60,world)
      r.draw(view,world,screen.localTick,mode!=='B')
      const p = view.players[0], {phase,pos} = p.blade
      if (p.stance?.kind==='throw') assert.ok(r.arcs.some(a=>a.r>0.6 && dist(a.pos,p.pos)<1e-9))
      phases.add(phase)
      const tail = r.lines.find(l=>l.width===0.17)
      assert.equal(!!tail,phase==='out'||phase==='back')
      if (tail) {
        tailError = Math.max(tailError,dist(tail.points[1]!,pos))
        if (phase==='back' && dot(sub(tail.points[1]!,tail.points[0]!),sub(p.pos,pos))<0) opposite++
      }
      if (phase==='held') { previous=undefined; continue }
      assert.ok(r.labels.includes(({out:'去',hover:'停',back:'回',down:'拾'})[phase]))
      if (phase==='down') assert.ok(r.arcs.some(a=>a.r===0.85 && dist(a.pos,pos)<1e-9))
      const angle = r.spins[0]!
      if (previous && phase!=='down') {
        const d = dist(previous.pos,pos)
        if (previous.phase!==phase) transition = Math.max(transition,d)
        if (d>1e-9) { moving++; if (angle===previous.angle) freezes++ }
        spinJump = Math.max(spinJump,Math.abs(Math.atan2(Math.sin(angle-previous.angle),Math.cos(angle-previous.angle))))
      }
      previous = { phase,angle,pos }
    }
  }
  return {mode,wall,phases:[...phases],tailError,opposite,freezes,moving,transition,spinJump}
}
