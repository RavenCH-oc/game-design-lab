import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { runBrowser, folder } from './chromium.mjs'
import { openCase, closeCase, seek } from './browser-examples.mjs'

function hook() {
  const ctx=CanvasRenderingContext2D.prototype, clear=ctx.resetTransform
  let paints=0, draws=0
  ctx.resetTransform=function() {
    if (this.canvas.id==='board') paints++
    return clear.call(this)
  }
  const gl=WebGL2RenderingContext.prototype
  for (const name of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']) {
    const draw=gl[name]
    gl[name]=function(...args) {
      if (this.canvas.id==='depth') draws++
      return draw.apply(this,args)
    }
  }
  window.measure=duration=>new Promise(resolve=>{
    const frames=[], states=new Set()
    let before,first,lastPaint,lastDraw
    function take(t) {
      if (first===undefined) first=t
      if (before!==undefined) frames.push([Number((t-before).toFixed(3)),paints-lastPaint,draws-lastDraw])
      states.add(document.getElementById('bState').textContent)
      before=t
      lastPaint=paints
      lastDraw=draws
      if (t-first<duration) requestAnimationFrame(take)
      else resolve({frames,states:[...states],seconds:(t-first)/1000})
    }
    requestAnimationFrame(take)
  })
}

const control=process.argv.includes('--idle-control')
const edition=control ? 'control' : 'limited'
const setups=[
  [1280,720,1,'high',1],[360,740,2,'low',1],[360,740,2,'2d',1],
  [360,740,2,'low',4],[360,740,2,'2d',4],
]
const samples=[]
const pick="document.body.classList.contains('picking')"
const battle="document.body.classList.contains('fighting')"
const lit="!!document.querySelector('#arena.lit #depth')"
const rounded=n=>Number(n.toFixed(3))

async function metrics(p) {
  const {metrics}=await p.send('Performance.getMetrics')
  const r=Object.fromEntries(metrics.map(({name,value})=>[name,value]))
  return { task:r.TaskDuration, script:r.ScriptDuration }
}

async function run(page,settings,pass) {
  const [w,h,dpr,quality,cpu]=settings, mobile=w<900
  const p=await page('/?game=royale&level=fixed&map=aurora-1'+(quality==='2d'?'&view=2d':''),w,h,'('+hook.toString()+')()')
  const row=[]
  async function sample(phase) {
    await p.frames(12)
    assert.equal(await p.evaluate("document.querySelector('#detail').value"),quality)
    const before=await metrics(p)
    const {frames,states,seconds}=await p.evaluate('measure(2400)')
    const after=await metrics(p)
    assert.equal(await p.evaluate(lit),quality!=='2d')
    const size=await p.evaluate("['board','depth'].map(id=>{const c=document.getElementById(id);return c?[c.width,c.height]:null})")
    const n=frames.length
    const byTime=frames.map(f=>f[0]).sort((a,b)=>a-b)
    const total=ix=>frames.reduce((v,f)=>v+f[ix],0)
    const paints=total(1), calls=total(2)
    const data={pass,w,h,dpr,quality,cpu,phase,seconds:rounded(seconds),n,paints,calls,size,
      hz:rounded(paints/seconds),taskMs:rounded((after.task-before.task)*1000/seconds),
      scriptMs:rounded((after.script-before.script)*1000/seconds),p95:byTime[Math.ceil(n*.95)-1],
      slow:byTime.filter(t=>t>33.4).length,max:byTime.at(-1),states}
    samples.push({...data,frames})
    row.push([phase,data.hz,data.taskMs,data.p95])
    if (quality==='2d') assert.equal(calls,0)
    else if (paints) assert.ok(calls>0)
    if (phase==='play') {
      assert.equal(await p.evaluate(battle),true)
      assert.ok(frames.every(f=>f[1]===1),'進行中每個畫面都要畫')
      assert.ok(states.some(v=>v==='去程'||v==='鏢落地'))
    } else if (phase==='preview') {
      if (!control) assert.ok(data.hz<=32)
      assert.ok(data.hz>0)
    } else {
      assert.equal(await p.evaluate("document.getElementById('moment').textContent"),'第 91 刻')
      if (!control) assert.equal(paints,0)
    }
  }
  try {
    await p.send('Performance.enable')
    if (mobile) await p.enableTouch()
    await p.resize(w,h,dpr)
    await p.send('Emulation.setCPUThrottlingRate',{rate:cpu})
    await p.wait(pick+(quality==='2d'?'':' && '+lit),'預熱選角')
    await sample('preview')
    await openCase(p,'harbor-1','4',mobile)
    await seek(p,91)
    await sample('paused')
    await closeCase(p,'harbor-1',mobile)
    await p.choose('island','aurora-1')
    await p.wait(pick+" && document.body.dataset.map==='aurora-1'",'四人原圖')
    await p.press('#go',mobile)
    await p.wait(battle,'四人固定投擲')
    await sample('play')
    console.log(pass,w,quality,cpu,...row)
  } catch (error) {
    await p.capture('idle-error')
    console.error(row)
    throw error
  } finally { await p.close() }
}

await runBrowser(false,async ({page})=>{
  for (const pass of [1,2]) for (const settings of pass===1?setups:[...setups].reverse()) {
    await run(page,settings,pass)
    await writeFile(join(folder,'idle-'+edition+'.json.gz'),gzipSync(JSON.stringify(samples)+'\n',{level:9}))
  }
})
