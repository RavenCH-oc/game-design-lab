// 僅供隔離瀏覽器載入。離屏畫布沿用遊戲中的場地矩形、字型、投影、選敵和前景繪製。
import { arena } from '../ui/arena.ts'
import { target } from '../ui/input.ts'
import { onScreen, screenPoint, shotPreview } from '../ui/projection.ts'
import { replayTimeline } from '../core/engine.ts'
import { launchPreview, sub, unit } from '../core/geometry.ts'
import { expand } from '../record.ts'

export function collect(record,depth) {
  const board=document.getElementById('board'), field=document.getElementById('field')
  const canvas=document.createElement('canvas')
  canvas.getBoundingClientRect=()=>board.getBoundingClientRect()
  const ctx=canvas.getContext('2d'), original=ctx.fillText
  const display=arena(canvas,field,true), camera=display.camera
  const {zoom:z}=camera
  const rows=[]
  let labels
  ctx.fillText=function(text,x,y,...rest) {
    const h=Number(this.font.match(/([\d.]+)px/)[1])
    labels.push([text,x,y,this.measureText(text).width,h])
    return original.call(this,text,x,y,...rest)
  }
  for (const {view:w} of replayTimeline(expand(record))) {
    const a=w.players[0]
    if (w.result || a.dead || a.stance || a.dash || a.blade.phase!=='held') continue
    const launch=launchPreview(a,{x:0,y:0},w.tick,w.brake,w.mapId)
    if (launch.fall) continue
    const enemy=target(w), direction=unit(sub(enemy.pos,launch.pos))
    const shot=shotPreview(launch.pos,direction,w.mapId)
    const tip=onScreen(camera,launch.pos,shot.end,.5*z)
    const pos=screenPoint(camera,tip.pos)
    const names={A:'你',B:'鉚釘',C:'焰尾',D:'D 皮普'}
    labels=[]
    display.draw(w,{depth,labels:names,active:'throw',launch,direction,dash:direction,
      localTick:w.tick,predicted:false,online:false,bounces:{},canceled:false,trails:false,hitbox:false,
      target:w.players.length===4?enemy.id:undefined},[])
    const heads=[],kinds=['guide']
    for (const p of w.players) if (!p.dead) {
      const foot=screenPoint(camera,p.pos)
      heads.push([p.id,foot.x,foot.y-.23*z*camera.tilt-(depth ? 0.5 : 0)*z+.38*z,.9*z,.76*z])
      kinds.push('actor')
      if (p.blade.phase!=='held') kinds.push('weapon')
    }
    if (kinds.length!==labels.length || !/^(撞柱|折返)/.test(labels[0][0])) throw Error('缺少瞄準資料')
    rows.push({tick:w.tick,labels,heads,kinds,tip:[enemy.id,pos.x,pos.y+.34*z,.68*z,.68*z]})
  }
  return {camera,rows}
}
