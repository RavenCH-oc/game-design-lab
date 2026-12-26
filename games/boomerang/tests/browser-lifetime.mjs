import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { runBrowser, folder, until } from './chromium.mjs'
import { openCase, closeCase, seek } from './browser-examples.mjs'

// 觀測只在隔離測試頁生效。跨頁只存繪圖環境的建立和主動釋放次數。
function track() {
  const c=window.counters={paints:0,contexts:0,lost:0,instances:[]}
  const seen=new WeakSet(), canvas=HTMLCanvasElement.prototype, get=canvas.getContext
  const count=field=>sessionStorage.setItem(field,String(Number(sessionStorage.getItem(field))+1))
  canvas.getContext=function(...args) {
    const gl=get.apply(this,args)
    if (gl && args[0]==='webgl2' && ['depth','model'].includes(this.id) && !seen.has(gl)) {
      seen.add(gl)
      c.contexts++
      count(this.id+'Opened')
      this.addEventListener('webglcontextlost',()=>c.lost++)
      const ext=gl.getExtension('WEBGL_lose_context'), close=ext.loseContext.bind(ext)
      let used=false
      ext.loseContext=()=>{
        if (!used) count(this.id+'Closed')
        used=true
        return close()
      }
    }
    return gl
  }
  const ctx=CanvasRenderingContext2D.prototype, clear=ctx.resetTransform
  let calls=[]
  ctx.resetTransform=function() {
    if (this.canvas.id==='board') {
      c.instances=calls
      c.paints++
      calls=[]
    }
    return clear.call(this)
  }
  const proto=WebGL2RenderingContext.prototype
  for (const name of ['drawArraysInstanced','drawElementsInstanced']) {
    const draw=proto[name]
    proto[name]=function(...args) {
      if (this.canvas.id==='depth') calls.push(args.at(-1))
      return draw.apply(this,args)
    }
  }
}

const source='('+track.toString()+')()'
const lit="!!document.querySelector('#arena.lit #depth')"
const pick="document.body?.classList.contains('picking')"
const mode="document.querySelector('#detail')?.value"
const actor="document.querySelector('#picks [aria-pressed=true]')?.dataset.actor"
const size="['board','depth'].map(k=>{const c=document.getElementById(k);return c?[c.width,c.height]:null})"
const maps=['harbor-1','grove-1','kiln-1','aurora-1','island-3']
const cast=['pip','bolt','ember']
const control=process.argv.includes('--lifetime-control')
const long=process.argv.includes('--heap')
const result={still:{},heap:[],visits:[]}

async function screen(p,detail) {
  if (await p.evaluate(mode)!==detail) await p.choose('detail',detail)
  await p.wait(detail==='2d'?"!document.querySelector('#depth')":lit,'畫質 '+detail)
  await p.frames(5)
  assert.equal(await p.evaluate(mode),detail)
}

async function still(p,name,tick=91) {
  await p.frames(5)
  const c=await p.evaluate('counters')
  await p.frames(12)
  assert.deepEqual(await p.evaluate('counters'),c,'停格不應再畫')
  const text=await p.evaluate("document.getElementById('moment').textContent")
  const bounds=await p.evaluate(size)
  assert.equal(text,'第 '+tick+' 刻')
  if (tick===91) assert.match(await p.evaluate("document.getElementById('cue').textContent"),/格擋成功/)
  const last=Object.values(result.still).at(-1)
  if (last) assert.ok(c.paints>last.paints,'換刻或畫面失效後沒有重繪')
  result.still[name]={...c,tick,bounds}
  if (['before','flat','resume','retina','rewind'].includes(name)) await p.capture('life-'+name)
  return c.instances
}

async function pauseTest(p) {
  await openCase(p,maps[0],'4')
  await seek(p,91)
  await still(p,'desktop')
  await p.resize(360,740,2)
  await p.wait("document.getElementById('board').width===720",'旋轉並改變比例')
  const before=await still(p,'before')
  assert.deepEqual(result.still.before.bounds,[[720,1480],[720,1480]])
  await p.evaluate("document.getElementById('depth').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()")
  await p.wait(mode+"==='2d' && !document.querySelector('#depth')",'停格時中斷')
  await still(p,'flat')
  assert.equal(result.still.flat.lost,1)
  assert.deepEqual(result.still.flat.bounds,[[720,1480],null])
  await screen(p,'high')
  const resume=await still(p,'resume')
  await seek(p,135)
  await still(p,'forward',135)
  await seek(p,91)
  const rewind=await still(p,'rewind')
  assert.deepEqual(rewind,before,'倒帶後的實例數')
  if (!control) assert.deepEqual(resume,before,'裝置重建後要補回同刻的格擋火花')
  await p.resize(360,740,1)
  if (!control) {
    await p.wait("document.getElementById('board').width===360",'只變更螢幕像素比',2000)
    await still(p,'retina')
    assert.deepEqual(result.still.retina.bounds,[[360,740],[360,740]])
  } else {
    await p.frames(30)
    result.unobservedRatio=await p.evaluate(size)
  }
  await p.resize(1280,720,1)
  await p.wait("document.getElementById('board').width===1280",'轉回桌面')
  await closeCase(p,maps[0])
  console.log('裝置中斷前、重建、倒帶',before,resume,rewind,'單獨改 DPR',result.unobservedRatio??result.still.retina.bounds)
}

async function collect(p,cycles) {
  await p.choose('island',maps[0])
  await p.press('#picks [data-actor=pip]')
  await screen(p,'high')
  await p.wait('counters.contexts-counters.lost===1','只保留目前繪圖環境')
  await p.frames(15)
  await p.send('HeapProfiler.collectGarbage')
  await p.frames(3)
  const { usedSize,embedderHeapUsedSize,backingStorageSize }=await p.send('Runtime.getHeapUsage')
  const { documents,nodes,jsEventListeners }=await p.send('Memory.getDOMCounters')
  const { contexts,lost }=await p.evaluate('counters')
  const row={cycles,usedSize,embedderHeapUsedSize,backingStorageSize,documents,nodes,jsEventListeners,contexts,lost}
  result.heap.push(row)
  if (long && cycles%45===0) {
    row.groups=await p.heap()
    console.log('回收後分類',cycles,row.groups.code,row.groups.object,row.groups.array)
  }
  assert.equal(await p.evaluate("document.querySelectorAll('#depth').length"),1)
  assert.equal(await p.evaluate("document.getElementById('gameCount').textContent"),'0 場')
  console.log('戰例往返',cycles,'回收後 JS',usedSize,'DOM',nodes,jsEventListeners,'繪圖環境',contexts,lost)
}

async function cycles(p) {
  await collect(p,0)
  for (let n=0;n<(long?225:45);n++) {
    const id=cast[n%3], map=maps[n%5], detail=['low','2d','high'][(n+Math.floor(n/15))%3]
    await screen(p,detail)
    await p.press('#picks [data-actor='+id+']')
    await openCase(p,map,'4')
    await seek(p,91)
    await p.frames(3)
    assert.equal(await p.evaluate(lit),detail!=='2d')
    await closeCase(p,map)
    assert.equal(await p.evaluate(actor),id)
    if (n%5===4) await collect(p,n+1)
  }
}

async function gallery(p) {
  for (let n=0;n<12;n++) {
    const id=cast[(n+1)%3],map=maps[n%5]
    await p.choose('island',map)
    await p.frames()
    await p.press('#guide')
    await until(()=>p.evaluate("location.pathname.endsWith('gallery.html') && document.querySelector('#portrait')?.hidden && counters?.contexts===1").catch(()=>false),'從選角進入圖鑑')
    await p.press('#choices [data-actor='+id+']')
    await p.press('[data-camera=phone]')
    await p.frames(6)
    if (n===0) {
      if (await p.evaluate("document.getElementById('play').textContent==='暫停'")) await p.press('#play')
      const model="document.getElementById('model')"
      for (const ratio of [1.5,2,1]) {
        await p.resize(1280,720,ratio)
        await p.wait(model+'.width===Math.round('+model+'.clientWidth*'+ratio+')','圖鑑停格換螢幕',2000)
        await p.frames(3)
      }
    }
    await p.press('#join')
    await until(()=>p.evaluate(pick+' && '+lit).catch(()=>false),'從圖鑑上場')
    await p.frames(6)
    assert.equal(await p.evaluate(actor),id)
    assert.equal(await p.evaluate('document.body.dataset.map'),map)
    const numbers=await p.evaluate("['depthOpened','depthClosed','modelOpened','modelClosed'].map(x=>+sessionStorage.getItem(x))")
    assert.equal(numbers[0]-numbers[1],1)
    assert.deepEqual(numbers.slice(2),[n+1,n+1])
    result.visits.push({id,map,numbers})
  }
  console.log('圖鑑往返',result.visits.length,result.visits.at(-1).numbers)
}

await runBrowser(false,async ({page})=>{
  const p=await page('/.proxy/?actor=bolt&map=harbor-1',1280,720,source)
  try {
    await p.wait(pick+' && '+lit,'啟動 3D')
    await pauseTest(p)
    if (!control) {
      await cycles(p)
      await gallery(p)
    }
    await writeFile(join(folder,control?'life-control.json':long?'life-long.json':'life.json'),JSON.stringify(result,null,2)+'\n')
  } catch (error) {
    console.error(await p.evaluate('[location.pathname,document.body.className,window.counters,devicePixelRatio]'))
    await p.capture('life-error')
    throw error
  } finally { await p.close() }
})
