import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { runBrowser, folder } from './chromium.mjs'
import { hook, metrics } from './paint-probe.mjs'

const control=process.argv.includes('--rest-control')
const setups=[[1280,720,1,'high'],[360,740,2,'low'],[360,740,2,'2d']]
const pick="document.body.matches('.picking')"
const play="document.body.matches('.fighting')"
const panel="!document.getElementById('panel').hidden"
const result="document.getElementById('go').textContent==='立即再戰'"
const lobby="document.getElementById('lobby').open && !document.getElementById('ready').hidden"
const lit="!!document.querySelector('#arena.lit #depth')"
const round=n=>Number(n.toFixed(3))
const runs=[]

async function run(page,pass,[w,h,dpr,quality],order) {
  const mobile=w<900
  const p=await page('/?level=still&map=harbor-1'+(quality==='2d'?'&view=2d':''),w,h,'('+hook.toString()+')()')
  const totals=[]
  async function sample(phase,check,live=false) {
    await p.wait(check,phase)
    if (!live) await p.evaluate('new Promise(r=>setTimeout(()=>r(true),1250))')
    const before=await metrics(p)
    const {frames,seconds}=await p.evaluate('measure(1600)')
    const after=await metrics(p)
    assert.equal(await p.evaluate(check),true,phase)
    assert.equal(await p.evaluate(lit),quality!=='2d')
    assert.equal(await p.evaluate("document.getElementById('detail').value"),quality)
    const total=i=>frames.reduce((n,f)=>n+f[i],0)
    const paints=total(1), calls=total(2), hz=round(paints/seconds)
    if (live) assert.ok(frames.every(f=>f[1]===1),'進入實戰立刻恢復逐幀繪製')
    if (!live && !control) assert.ok(hz<=32,'等待期間持續全速重繪 '+phase)
    assert.ok(hz>0)
    assert.equal(calls>0,quality!=='2d')
    const task=round(1000*(after.task-before.task)/seconds), script=round(1000*(after.script-before.script)/seconds)
    runs.push({order,w,h,dpr,quality,phase,seconds:round(seconds),paints,calls,hz,task,script,frames})
    totals.push([phase,hz,task])
  }
  try {
    await p.send('Performance.enable')
    if (mobile) await p.enableTouch()
    await p.resize(w,h,dpr)
    await p.wait(pick+(quality==='2d'?'':' && '+lit),'3D 或平面選角')
    await p.press('#online',mobile)
    await p.evaluate("document.getElementById('password').value="+JSON.stringify(pass)+";void 0")
    await p.press('#create',mobile)
    await sample('lobby',lobby)
    await p.click('exit')
    await p.wait(pick,'離房')
    await p.press('#go',mobile)
    await sample('play',play,true)
    await p.press(mobile?'#pause':'#menu',mobile)
    await sample('panel',panel)
    await p.click('close')
    await sample('pause',"!document.body.matches('.picking,.fighting') && document.getElementById('panel').hidden && document.getElementById('go').textContent==='繼續'")
    await p.press('#go',mobile)
    await sample('resume',play,true)
    await p.key(mobile?'KeyS':'KeyA',true)
    await p.wait(result,'向外移動出界')
    await p.key(mobile?'KeyS':'KeyA',false)
    await sample('end',result)
    await p.press('#go',mobile)
    await sample('again',play,true)
    console.log(order,w,quality,...totals)
  } finally { await p.close() }
}

await runBrowser(false,async({page,pass})=>{
  for (const order of [1,2]) for (const setup of order===1?setups:[...setups].reverse()) {
    await run(page,pass,setup,order)
    await writeFile(join(folder,control?'rest-control.json.gz':'rest.json.gz'),gzipSync(JSON.stringify(runs)+'\n',{level:9}))
  }
})
