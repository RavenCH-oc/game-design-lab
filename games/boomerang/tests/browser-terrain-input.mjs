import assert from 'node:assert/strict'
import { createTerrain, getTerrain, preview, step } from '../index.ts'
import { dist, sub, unit } from '../core/geometry.ts'
import { heights, planePoint } from '../ui/plane.ts'
import { battleFit, screenPoint, shotPreview, worldPoint } from '../ui/projection.ts'
import { read } from './browser-round.mjs'
import { advance, capture } from './browser-terrain-tools.mjs'

// 從實際繪到 #board 的線段與圓心讀取座標，不變更遊戲狀態或輸入。
function inspect() {
  const proto = CanvasRenderingContext2D.prototype
  let points=[],arc
  for (const key of ['resetTransform','beginPath','lineTo','arc','fill','stroke']) {
    const original=proto[key]
    proto[key]=function(...args) {
      if (this.canvas.id==='board') {
        if (key==='resetTransform') window.drawing={lines:[],circles:[]}
        if (key==='beginPath') { points=[]; arc=undefined }
        if (key==='lineTo') points.push({x:args[0],y:args[1]})
        if (key==='arc') arc={x:args[0],y:args[1],radius:args[2]}
        if (key==='fill' || key==='stroke') {
          const m=this.getTransform(), k=this.canvas.clientWidth/this.canvas.width
          const project=point=>{
            const p=m.transformPoint(point)
            return {x:p.x*k, y:p.y*k}
          }
          const color=key==='fill' ? this.fillStyle : this.strokeStyle
          if (points.length===2) drawing.lines.push({width:this.lineWidth,color,points,screen:points.map(project)})
          if (arc) drawing.circles.push({kind:key,radius:arc.radius,color,...project(arc)})
        }
      }
      return original.apply(this,args)
    }
  }
}
export const observe='('+inspect.toString()+')();'
const vector=segment=>unit(sub(segment.points[1],segment.points[0]))
const line=(p,width)=>p.evaluate('drawing.lines.find(l=>Math.abs(l.width-'+width+')<1e-6)')
const close=(a,b,epsilon=0.05)=>assert.ok(dist(a,b)<epsilon,JSON.stringify({a,b,epsilon}))

async function camera(p,id) {
  const [area,touch,portrait]=await p.evaluate("[document.getElementById('field').getBoundingClientRect().toJSON(),document.body.classList.contains('touch'),document.body.classList.contains('portrait')]")
  return battleFit(area,touch,portrait,id)
}
async function mouse(p,pos) {
  await p.mouse('mousePressed',pos.x,pos.y,'left')
  await p.mouse('mouseReleased',pos.x,pos.y,'left')
}
async function drag(p,slot,portrait) {
  const start=await p.center('#'+slot)
  await p.touch('Start',start)
  await p.touch('Move',{x:start.x+(portrait ? 0 : 35),y:start.y-(portrait ? 35 : 0)})
}

export async function shot(p,id,mobile,depth,width,save=false) {
  const cam=await camera(p,id)
  let world=createTerrain(42,id,2)
  const pos=world.players[0].pos
  const height=depth?heights.P2:heights.P0
  const shown=v=>screenPoint(cam,planePoint(v,cam,height))
  const goal=shown({x:0,y:0.4})
  const cursor={x:Math.round(goal.x),y:Math.round(goal.y)}
  const expected=mobile ? {x:1,y:0} : unit(sub(planePoint(worldPoint(cam,cursor),cam,-height),pos))
  if (mobile) await drag(p,'throw',cam.portrait)
  else await p.mouse('mouseMoved',cursor.x,cursor.y)
  await p.frames()
  const guide=await line(p,mobile ? .13 : .075)
  assert.ok(guide,'投擲指引')
  close(vector(guide),expected,1e-6)
  close(guide.screen[0],shown(pos))
  const tip=shotPreview(pos,expected,id)
  close(guide.screen[1],shown(tip.end))
  if (!mobile) {
    const command=await line(p,.065)
    close(vector(command),expected,1e-6)
  }
  if (mobile) await p.touch('End')
  else await mouse(p,cursor)
  await advance(p,1)
  const locked=await line(p,.12)
  assert.ok(locked,'按鍵後的蓄力線')
  close(vector(locked),expected,1e-6)
  const input={action:{ kind:'throw',dir:expected }}
  // 雙方尚未接觸，從出生位置獨立重算主角這把鏢。
  for (let t=0;t<18;t++) world=step(world,t?{}:{A:input}).state
  await advance(p,17)
  const predicted=shown(world.players[0].blade.pos)
  const pins=await p.evaluate("drawing.circles.filter(c=>c.kind==='fill'&&c.color==='#ffed74')")
  assert.ok(pins.some(arc=>dist(arc,predicted)<.05),'鏢心應在投影點 '+JSON.stringify({id,predicted,pins}))
  if (save) await capture(p,id+'-'+width)
  await advance(p,3)
  assert.equal(await read(p,'aState'),'可折返')
  if (mobile) await p.press('#throw',true)
  else await mouse(p,cursor)
  await advance(p,1)
  assert.equal(await read(p,'aState'),'折返中')
  await advance(p,3)
  assert.equal(await read(p,'aState'),'回程')
}

async function approach(p,cam,mobile,ticks) {
  if (mobile) {
    const from=await p.center('#stick')
    await p.touch('Start',from)
    await p.touch('Move',{x:from.x+(cam.portrait ? 0 : 55), y:from.y-(cam.portrait ? 55 : 0)})
  } else await p.key('KeyD',true)
  await advance(p,ticks)
  if (mobile) await p.touch('End')
  else await p.key('KeyD',false)
  await advance(p,2)
  // 與瀏覽器獨立演算。先站兩刻，跑到指定位置，再用 C150 煞停兩刻。
  let world=createTerrain(42,'bridges-1',2)
  for (let t=0;t<ticks+4;t++) world=step(world,t>=2 && t<ticks+2 ? {A:{move:{x:1,y:0}}} : {}).state
  return world.players[0].pos
}

export async function dash(p,id,mobile,depth=true,run=0) {
  const cam=await camera(p,id)
  const from=getTerrain(id).duel
  const origin=run ? await approach(p,cam,mobile,run) : {x:-from.x,y:-from.y}
  const cursor={x:Math.round(cam.origin.x),y:Math.round(cam.origin.y)}
  const direction=mobile ? {x:1,y:0} : unit(sub(worldPoint(cam,cursor),origin))
  if (mobile) await drag(p,'dash',cam.portrait)
  else {
    await p.mouse('mouseMoved',cursor.x,cursor.y)
    await p.key('KeyQ',true)
  }
  await p.frames()
  const landing=preview(origin,direction,run ? 4+run : 27,id)
  assert.equal(landing.how,run===51?'fall':'safe')
  const end=screenPoint(cam,landing.pos)
  const marks=await p.evaluate("drawing.circles.filter(c=>c.kind==='fill'&&c.radius===.43)")
  assert.ok(marks.some(arc=>dist(arc,end)<.05),'地面衝刺預覽')
  if (landing.how==='fall') assert.equal(await p.evaluate("drawing.lines.filter(l=>Math.abs(l.width-.11)<1e-6&&l.color==='#ff4542').length"),2)
  else assert.ok(await p.evaluate("drawing.circles.some(c=>c.kind==='stroke'&&c.radius===.27&&c.color==='#48ffb0')"))
  if (run && cam.portrait) await capture(p,'bridge-'+landing.how+'-360')
  if (mobile) await p.touch('End')
  else await p.key('KeyQ',false)
  await advance(p,1)
  assert.equal(await read(p,'aState'),'衝刺中')
  await advance(p,11)
  if (landing.how==='fall') {
    assert.equal(await read(p,'stage'),'終局')
    assert.match(await read(p,'outcome'),/衝刺時跌出地面/)
    return
  }
  if (run) assert.ok(landing.pos.x>1.3,'已越過水道')
  const actual=screenPoint(cam,planePoint(landing.pos,cam,depth ? heights.P2 : heights.P0))
  assert.ok((await p.evaluate("drawing.circles.filter(c=>c.kind==='stroke')")).some(c=>dist(c,actual)<.05),'衝刺實際終點')
}

export async function finish(p,mobile) {
  // 朝場外移動，直到真正結算。四人出局後仍繼續跟看。
  if (mobile) {
    const origin=await p.center('#stick')
    const vertical=await p.evaluate("document.body.classList.contains('portrait')")
    await p.touch('Start',origin)
    await p.touch('Move',{x:origin.x-(vertical ? 0 : 55), y:origin.y+(vertical ? 55 : 0)})
  } else await p.key('KeyA',true)
  for (let i=0;i<15;i++) {
    await advance(p,180)
    if (await p.evaluate("!document.getElementById('watch').hidden")) break
  }
  if (mobile) await p.touch('End')
  else await p.key('KeyA',false)
  assert.equal(await read(p,'stage'),'終局')
}
