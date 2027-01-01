import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { allTerrainIds, createTerrain, getTerrain, preview, step } from '../index.ts'
import { dist, sub, unit } from '../core/geometry.ts'
import { battleFit, screenPoint, worldPoint } from '../ui/projection.ts'
import { heights, planePoint } from '../ui/plane.ts'
import { read } from './browser-round.mjs'
import { advance, clock, dialog, measure, picking } from './browser-terrain-tools.mjs'

export const card=id=>'[data-terrain="'+id+'"]'
const folder=new URL('../trials/return/play/',import.meta.url)

export async function capture(p,name) {
  if (!process.argv.includes('--write')) return
  await p.frames()
  await mkdir(folder,{recursive:true})
  const {data}=await p.send('Page.captureScreenshot',{format:'webp',quality:94})
  await writeFile(new URL(name+'.webp',folder),Buffer.from(data,'base64'))
}

// 只觀察戰場畫布實際顯示的鏢況。不讀取私有狀態或改變繪圖。
function observeMarks() {
  const proto=CanvasRenderingContext2D.prototype
  const reset=proto.resetTransform, write=proto.fillText, dash=proto.setLineDash
  proto.resetTransform=function(...args) {
    if (this.canvas.id==='board') window.marks={ captions:[], harmless:false }
    return reset.apply(this,args)
  }
  proto.fillText=function(...args) {
    if (this.canvas.id==='board') marks.captions.push(args[0])
    return write.apply(this,args)
  }
  proto.setLineDash=function(list) {
    if (this.canvas.id==='board' && list[0]===.15 && list[1]===.13) marks.harmless=true
    return dash.call(this,list)
  }
}
export const marks='('+observeMarks.toString()+')();'

export async function menuLayout(page) {
  const p=await page('/?view=2d',1280,720,clock)
  const sizes=[
    [320,568],[360,640],[360,740],[375,812],[390,844],[540,720],[768,1024],
    [568,320],[640,360],[740,360],[800,360],[844,390],[640,480],[720,540],[820,610],
    [900,650],[901,540],[960,540],[1024,768],[1280,720],
  ]
  const options=['#terrainClose',...allTerrainIds.map(card),'#terrainSeats','#terrainLevel',
    '#terrainSeed','#terrainDetail','#terrainExit','#terrainGo']
  const errors=[]
  try {
    await p.wait(picking,'選角')
    for (const [w,h] of sizes) {
      await p.resize(w,h)
      await p.frames(4)
      await p.press('#terrainEntry')
      await p.wait(dialog,'戰術選圖')
      await p.choose('terrainLevel','master')
      await p.press(card('bridges-1'))
      for (const [id,fields] of [
        ['bridges-1',['#tryReturn','#terrainDemo','#terrainControl']],
        ['bridges-1',['#hitReturn','#hitDrop','#returnKick','#returnCounter']],
        ['sky-1',['#hitReturn','#hitDrop']],
        ['altar-3',['#hitReturn','#hitDrop']],
      ]) {
        if (fields.includes('#returnKick')) await p.press('#tryReturn')
        if (id!=='bridges-1') await p.press(card(id))
        await p.frames(2)
        const result=await measure(p,[...options,...fields])
        if (result.length) errors.push([w,h,id,result])
      }
      await p.click('terrainClose')
      await p.frames()
    }
    assert.deepEqual(errors,[])
    console.log('六圖選擇、四人兩種規則與戰例按鈕通過',sizes.length,'種視窗')
  } finally { await p.close() }
}

async function camera(p,id) {
  const [area,touch,portrait]=await p.evaluate("[document.getElementById('field').getBoundingClientRect().toJSON(),document.body.classList.contains('touch'),document.body.classList.contains('portrait')]")
  return battleFit(area,touch,portrait,id)
}

// 同圖同種子，A 在第 2 刻後朝 C 出鏢。桌機點在 C 出生位置，觸控直接點投。
export async function hitC(p,mobile) {
  if (mobile) await p.press('#throw',true)
  else {
    const cam=await camera(p,'bridges-1'), point=getTerrain('bridges-1').royale
    const {x,y}=screenPoint(cam,{x:-point.x,y:point.y})
    await p.mouse('mouseMoved',x,y)
    await p.mouse('mousePressed',x,y,'left')
    await p.mouse('mouseReleased',x,y,'left')
  }
  await advance(p,45)
  assert.equal(await read(p,'aState'),'去程')
  await advance(p,1)
  assert.equal(await p.evaluate("document.querySelectorAll('#survivors .out').length"),1)
}

export async function skyDash(p,mobile,run,depth) {
  const id='sky-1', cam=await camera(p,id)
  const right={x:1,y:0}
  const drag=async key=>{
    const from=await p.center('#'+key)
    await p.touch('Start',from)
    await p.touch('Move',{x:from.x+(cam.portrait?0:55),y:from.y-(cam.portrait?55:0)})
  }
  if (mobile) await drag('stick')
  else await p.key('KeyD',true)
  await advance(p,run)
  if (mobile) await p.touch('End')
  else await p.key('KeyD',false)
  await advance(p,2)
  let s=createTerrain(42,id,2)
  for(let t=0;t<run+4;t++) s=step(s,t>=2 && t<run+2 ? {A:{move:right}} : {}).state
  const origin=s.players[0].pos
  const cursor={x:Math.round(cam.origin.x),y:Math.round(cam.origin.y)}
  const dir=mobile ? right : unit(sub(worldPoint(cam,cursor),origin))
  const landing=preview(origin,dir,s.tick,id)
  assert.equal(landing.how,run===13?'fall':run===20?'fix':'safe')
  if (mobile) await drag('dash')
  else {
    await p.mouse('mouseMoved',cursor.x,cursor.y)
    await p.key('KeyQ',true)
  }
  await p.frames()
  const marks=await p.evaluate("drawing.circles.filter(c=>c.kind==='fill' && c.radius===.43)")
  assert.ok(marks.some(q=>dist(q,screenPoint(cam,landing.pos))<.05),'跨岸衝刺落地預覽')
  if (mobile) await p.touch('End')
  else await p.key('KeyQ',false)
  await advance(p,1)
  assert.equal(await read(p,'aState'),'衝刺中')
  await advance(p,11)
  if (landing.how==='fall') {
    assert.match(await read(p,'outcome'),/衝刺時跌出地面/)
    return
  }
  assert.ok(landing.pos.x>=-2-1e-8 && landing.pos.x<=2,'已到中島')
  const where=screenPoint(cam,planePoint(landing.pos,cam,depth?heights.P2:heights.P0))
  assert.ok((await p.evaluate("drawing.circles.filter(c=>c.kind==='stroke')")).some(q=>dist(q,where)<.05),'跨岸衝刺實際落地')
}
