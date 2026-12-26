import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { folder, runBrowser } from './chromium.mjs'
import { seek, closeCase } from './browser-examples.mjs'
import { load, probe } from './browser-cover.mjs'
import { actors } from '../roster.ts'
import { moments, motionRecord } from './motion-fixtures.ts'

const control=process.argv.includes('--motion-control')
const prefix=control?'before-':''
const samples=['actor,width,case,tick,expectedDifference,pixels']
const errors=[]

// 僅隔離頁保留 WebGL 取樣，直接比對 3D 色彩緩衝，排除 HUD 文字與操作線。
function observe() {
  const context=HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext=function(kind,options) {
    return context.call(this,kind,kind==='webgl2'?{...options,antialias:false,preserveDrawingBuffer:true}:options)
  }
  const frames=new Map()
  window.compareMotion=(t,first)=>{
    const gl=document.querySelector('#depth').getContext('webgl2')
    const w=gl.drawingBufferWidth, h=gl.drawingBufferHeight
    const pixels=new Uint8Array(w*h*4)
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
    if (first) { frames.set(t,pixels); return }
    const a=new Uint32Array(frames.get(t).buffer), b=new Uint32Array(pixels.buffer)
    frames.delete(t)
    let n=0
    for (let i=0;i<a.length;i++) if (a[i]!==b[i]) n++
    return n
  }
}

async function check(page,actor,w,h) {
  const p=await page('/?actor='+actor,w,h,probe+';('+observe.toString()+')()')
  try {
    await p.wait("!!document.querySelector('#arena.lit #depth')",'動作比對')
    for (const [name,[start,last,after]] of Object.entries(moments)) {
      for (const sign of [1,-1]) {
        const record=motionRecord(name,sign)
        await load(p,record)
        assert.equal(await p.evaluate("document.querySelector('#hud .cyan b').textContent"),'A '+actors[actor].name)
        for (const t of [...Array.from({length:last-start+1},(_,i)=>i+start),after]) {
          await seek(p,t)
          const n=await p.evaluate('compareMotion('+t+','+(sign===1)+')')
          if (sign===1) continue
          const changed=(name==='launch')===(t===after)
          samples.push([actor,w,name,t,+changed,n].join(','))
          if (changed?n<10:n!==0) errors.push([actor,w,name,t,n])
          if (actor==='pip' && t===start) await p.capture(prefix+'motion-'+name)
        }
        await closeCase(p,record.mapId)
      }
    }
    console.log(actor,w,'實戰出手與收勢',samples.length-1,'組，累積不符',errors.length)
  } finally {await p.close()}
}

await runBrowser(false,async({page})=>{
  for (const [actor,w,h] of [['pip',1280,720],['bolt',360,740],['ember',800,360]]) await check(page,actor,w,h)
  await writeFile(join(folder,prefix+'motion.csv'),samples.join('\n')+'\n')
  if (control) console.log('控制組反例',errors.slice(0,6))
  else assert.deepEqual(errors,[])
})
