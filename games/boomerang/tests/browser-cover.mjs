import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { folder, runBrowser } from './chromium.mjs'
import { openCase, closeCase, seek } from './browser-examples.mjs'
import { play, thrown, combo } from './cover-fixtures.mjs'
import { getMap, mapIds, limit, settings } from '../index.ts'
import { battleFit, screenPoint } from '../ui/projection.ts'

const samplesByCap=['width,height,map,pillar,tick,pixels,changed']
const control=process.argv.includes('--cover-control')
const prefix=control?'control-':''
function install() {
  const original=window.fetch.bind(window)
  window.fetch=(url,...args)=>window.fixture && String(url).endsWith('.json') ?
    Promise.resolve(new Response(window.fixture)) : original(url,...args)
  // 讀取原畫布上色前的靜態地圖，避免讀到上層的角色、特效及文字。
  // 固定離屏背景在同一種取樣路徑，避免多次讀回後換用軟體抗鋸齒。
  const context=HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext=function(kind,options) {
    return context.call(this,kind,kind==='2d' && !this.id && !this.isConnected ?
      {...options,willReadFrequently:true} : options)
  }
  const proto=CanvasRenderingContext2D.prototype, copy=proto.drawImage
  proto.drawImage=function(source,...args) {
    if (this.canvas.id==='board' && source instanceof HTMLCanvasElement) window.background=source
    return copy.call(this,source,...args)
  }
}
export const probe='('+install.toString()+')()'
const picking="document.body.classList.contains('picking')"
const status="document.querySelector('#aState').textContent"

export async function load(p,record) {
  await p.evaluate('window.fixture='+JSON.stringify(JSON.stringify(record))+';void 0')
  await openCase(p,record.mapId,'2')
  assert.equal(await p.evaluate('+document.querySelector("#scrub").max'),record.ticks)
}

function readCaps(points) {
  const bg=window.background, ctx=bg.getContext('2d')
  const {width,height}=document.querySelector('#board').getBoundingClientRect()
  const pixels=ctx.getImageData(0,0,bg.width,bg.height).data
  return points.map(({x,y})=>{
    const i=4*(Math.round(x*bg.width/width)+Math.round(y*bg.height/height)*bg.width)
    return pixels[i]*65536+pixels[i+1]*256+pixels[i+2]
  })
}
async function checkFloor(page,w,h) {
  const p=await page('/?view=2d',w,h,probe)
  const portrait=w<h
  let samples=0, changed=0, lost=0, total=0
  const errors=[]
  try {
    await p.wait(picking,'平面選角')
    const times=settings.stages.flatMap(({tick},i)=>i?[tick-settings.warning,tick]:[tick])
    for (const map of mapIds) {
      const {record}=play(map,'block',()=>undefined)
      assert.equal(record.ticks,limit)
      await load(p,record)
      await seek(p,0)
      const [area,touch]=await p.evaluate(`(()=>{
        const a=document.getElementById('board').getBoundingClientRect(), r=document.getElementById('field').getBoundingClientRect()
        return [{x:r.x-a.x,y:r.y-a.y,width:r.width,height:r.height},document.body.classList.contains('touch')]
      })()`)
      const cam=battleFit(area,touch,portrait)
      // 柱頂 49 個內點。各段和首段同一批像素比對，任何地板預警與裁切都不該蓋過柱身。
      const caps=getMap(map).pillars.map(center=>{
        const points=[]
        for(let i=-4;i<=4;i++) for(let j=-4;j<=4;j++) if (i*i+j*j<=16) {
          const q=screenPoint(cam,{x:center.x+i*.2,y:center.y+j*.2})
          points.push({...q,y:q.y-.5*cam.zoom*cam.tilt})
        }
        return points
      })
      const pixels=()=>p.evaluate('('+readCaps.toString()+')('+JSON.stringify(caps.flat())+')')
      const ref=await pixels()
      assert.ok(ref.includes(0x506b82) && ref.includes(0x304e67),'柱頂的兩層色帶')
      for (const t of times.slice(1)) {
        await seek(p,t)
        const data=await pixels()
        for(let i=0;i<caps.length;i++) {
          const size=caps[i].length
          const diff=data.slice(i*size,(i+1)*size).filter((value,j)=>{
            const expected=ref[i*size+j]
            if(value!==expected) errors.push([map,i,j,t,value.toString(16),expected.toString(16)])
            return value!==expected
          }).length
          samplesByCap.push([w,h,map,i,t,size,diff].join(','))
          if (diff) changed++
          if (diff===size) lost++
          total++
          samples+=size
        }
        if (map==='grove-1' && t===2520) await p.capture(prefix+'last-pillar-'+w)
      }
      await closeCase(p,map)
    }
    console.log(w+'×'+h,'縮圈與預警柱頂',{total,samples,changed,lost})
    if (!control && errors.length) console.log(errors.length,errors.slice(0,10))
    if (!control) assert.equal(changed,0)
  } finally { await p.close() }
}

async function behind(page,portrait) {
  const w=portrait?360:1280, h=portrait?740:720
  const p=await page('/',w,h,probe)
  try {
    await p.wait(picking+" && !!document.querySelector('#arena.lit #depth')",'立體版載入')
    const {record,events}=thrown(portrait)
    await load(p,record)
    const tick=type=>events.find(([,list])=>list.some(e=>e.type===type))[0]
    const launch=tick('launch'), hit=tick('wall'), done=tick('recalled')
    for (const [t,word,name] of [[launch-1,'蓄力中','windup'],[launch,'去程','release'],
      [hit-1,'去程','incoming'],[hit+23,'鏢落地','lost'],[done+14,'持鏢','back']]) {
      await seek(p,t)
      assert.equal(await p.evaluate(status),word)
      await p.capture(prefix+'tower-'+name+'-'+w)
    }
    await closeCase(p,record.mapId)
    for (const kick of [false,true]) {
      const {record}=combo(kick)
      await load(p,record)
      await seek(p,27)
      assert.equal(await p.evaluate(status),'衝刺中')
      const names=[]
      for (let t=28;t<=31;t++) {
        await seek(p,t)
        names.push(await p.evaluate(status))
        if (t===28) await p.capture(prefix+'chain-'+(kick?'kick':'slash')+'-'+w)
      }
      console.log(w+'×'+h,'落地前近戰與落地刻',names)
      if (!control) assert.deepEqual(names,Array(4).fill(kick?'踢擊中':'格擋中'))
      await closeCase(p,record.mapId)
    }
  } finally { await p.close() }
}

if (control || process.argv.includes('--cover')) await runBrowser(false,async ({page})=>{
  for (const [w,h] of [[360,740],[1280,720],[800,360]]) await checkFloor(page,w,h)
  await writeFile(join(folder,prefix+'cover-pixels.csv'),samplesByCap.join('\n')+'\n')
  if (process.argv.includes('--floor-only')) return
  await behind(page,false)
  await behind(page,true)
})
