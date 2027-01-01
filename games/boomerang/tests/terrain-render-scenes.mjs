// 只在隔離測試頁建立合成快照。共用試玩版的 Three.js 場景、前景畫布和座標反解。
import { createTerrain, snapshot } from '../core/engine.ts'
import { add, bounds, dist, ground, scale, unit, warning } from '../core/geometry.ts'
import { distanceToAxis } from '../core/capsule.ts'
import { getTerrain } from '../core/maps.ts'
import { terrainIds } from '../core/terrain.ts'
import { canStand } from '../core/recovery.ts'
import { lineup } from '../roster.ts'
import { arena } from '../ui/arena.ts'
import { createStage } from '../ui/world3d.mjs'
import { heights, planePoint } from '../ui/plane.ts'
import { screenPoint } from '../ui/projection.ts'

function canvas(w,h) {
  const c = document.createElement('canvas')
  c.width=w
  c.height=h
  return c
}
const board = canvas(960,600)
document.body.append(board)
const display = arena(board,board,true)
const image = canvas(1480,118+terrainIds.length*344)
const report = image.getContext('2d')
report.fillStyle = '#091d30'
report.fillRect(0,0,image.width,image.height)
const label = (s,x,y,size,color='#d4edf7') => {
  report.fillStyle=color
  report.font='bold '+size+'px "Microsoft JhengHei UI", sans-serif'
  report.fillText(s,x,y)
}
label('戰術地形　／　合成快照',20,38,24)
label('3D 高畫質　·　每格 1 m　·　僅供檢查顯示',1050,37,17)
const samples = [[360,'掩體淡化與飛行鏢'],[1110,'第一次塌陷預警'],[2520,'末圈，實牆仍擋鏢']]
for (const [i,[tick,text]] of samples.entries()) label(text+'　·　'+tick+' 刻',12+i*488,86,19,'#ffdb7c')

function arrange(map,tick,portrait) {
  const view = snapshot(createTerrain(42,map.id,map.seats.includes(2) ? 2 : 4))
  view.tick = tick
  const [a,b] = view.players
  const size = bounds(tick,map.id)
  if (tick===samples[0][0]) {
    // 貼近牆背，同時在另一堵牆後放置去程鏢。
    const rear = (wall,d) => {
      const along = p => portrait ? p.x : -p.y
      const at = along(wall.a)===along(wall.b) ? scale(add(wall.a,wall.b),.5) :
        along(wall.a)>along(wall.b) ? wall.a : wall.b
      return add(at,portrait?{x:1,y:0}:{x:0,y:-1},wall.r+d)
    }
    const left = map.walls.find(w=>w.a.x<0), right = map.walls.find(w=>w.a.x>0)
    a.pos = rear(left,.37)
    b.blade = { phase:'out',pos:rear(right,.15),dir:{x:-1,y:0},age:16 }
  } else if (tick===samples[2][0] && view.players.length===4) {
    for (const p of view.players) {
      p.pos = {x:Math.sign(p.pos.x)*size.x*.55,y:Math.sign(p.pos.y)*size.y*.47}
    }
  } else if (tick===samples[2][0]) {
    const positions = []
    for (let x=.8;x<size.x;x+=.05) if (canStand({x,y:0},size,map.id)) positions.push(x)
    const x = positions[Math.floor(positions.length/2)]
    b.pos = {x,y:0}
    a.pos = scale(b.pos,-1)
  }
  for (const p of view.players) {
    if (!canStand(p.pos,size,map.id)) throw Error('合成站位不合法 '+map.id+' '+tick)
    p.face = unit(scale(p.pos,-1))
    if (p.blade.phase==='held') p.blade.pos=p.pos
  }
  return view
}

// 單獨取無角色的底圖，排除牆身投影與邊緣描線，檢查塌陷前的紅帶及塌陷後的殘影。
function probe(view,pixels) {
  const id=view.mapId, map=getTerrain(id), size=bounds(view.tick,id), next=warning(view.tick,id)
  const counts={walk:0,alert:0,void:0}
  const pixel = p => {
    const {x,y}=screenPoint(display.camera,p)
    const i=(Math.floor(y)*pixels.width+Math.floor(x))*4
    return pixels.data.slice(i,i+3)
  }
  const limit = map.stages[0]
  for (let x=.5-limit.x;x<limit.x;x++) for (let y=.5-limit.y;y<limit.y;y++) {
    const p={x,y}
    if (map.walls.some(w=>distanceToAxis(p,w)<w.r+1.3)) continue
    const region = q => !ground(q,size,id) ? 'void' : next&&!ground(q,next,id) ? 'alert' : 'walk'
    const name=region(p)
    if ([-1,1].some(i=>[-1,1].some(j=>region({x:x+i*.29,y:y+j*.29})!==name))) continue
    const [r,g,b]=pixel(p)
    const actual = r>210 && g<160 && b<160 ? 'alert' :
      r>150 && g>170 && b>180 ? 'walk' : 'void'
    if (name!==actual) throw Error('畫素與規則不符 '+JSON.stringify({id,t:view.tick,p,name,actual,r,g,b}))
    counts[name]++
  }
  if (!counts.walk || !!next!==!!counts.alert) throw Error('地表或塌陷紅帶缺失或殘留 '+id)
  return counts
}

window.render = (w,h,detail) => {
  const depth=detail!=='2d', portrait=h>w, capture=w===960 && detail==='high'
  const back = canvas(w,h), scene = depth && createStage(back,detail)
  const merged = canvas(w,h).getContext('2d',{willReadFrequently:true})
  board.style.width=w+'px'
  board.style.height=h+'px'
  document.body.classList.toggle('touch',w<=800)
  document.body.classList.toggle('portrait',portrait)
  display.resize()
  const rows=[]
  try {
    for (const [i,id] of terrainIds.entries()) {
      const map = getTerrain(id)
      const duel = map.seats.includes(2)
      const height = depth && duel ? heights.P2 : heights.P0
      if (capture) label(map.name+'　／　'+id+(duel?'　·　雙人 P2':'　·　四席 P0'),12,123+344*i,18)
      display.selectMap(id)
      for (const [j,[tick]] of samples.entries()) {
        const view = arrange(map,tick,portrait)
        const options = {height,edge:view.trial?.radius,direction:view.players[0].face,canceled:true,bounces:{}}
        const draw = picture => {
          scene.reset()
          scene.draw({camera:display.camera,size:display.size,view:picture,options,cast:lineup(),now:1000*tick/60,effects:false})
          merged.drawImage(back,0,0)
        }
        const empty = {...view,players:view.players.map(p=>({...p,dead:'collapse'}))}
        if (scene) draw(empty)
        else {
          display.draw(empty,{...options,edge:undefined,depth:false},[])
          merged.drawImage(board,0,0)
        }
        const counts = probe(view,merged.getImageData(0,0,w,h))
        if (scene) draw(view)
        display.draw(view,{...options,depth},[])
        merged.drawImage(board,0,0)
        const blade = view.players[1].blade
        if (blade.phase==='out') {
          const point = screenPoint(display.camera,planePoint(blade.pos,display.camera,height))
          const [r,g,b] = merged.getImageData(Math.floor(point.x),Math.floor(point.y),1,1).data
          if ((duel && (r!==255 || g!==237 || b!==116)) || dist(display.invert(point,false,height),blade.pos)>1e-7) {
            throw Error('鏢心或瞄準反解錯位 '+JSON.stringify({id,w,h,detail,r,g,b}))
          }
        }
        if (capture) report.drawImage(merged.canvas,12+488*j,132+344*i,480,300)
        rows.push({id,tick,...counts})
      }
    }
    return rows
  } finally { if (scene) scene.dispose() }
}
window.image = () => image.toDataURL('image/webp',.95).split(',')[1]
