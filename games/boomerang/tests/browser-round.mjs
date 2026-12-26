// 固定瀏覽器的時鐘增量，保留實際頁面、鍵鼠、公開狀態、核心步進與渲染。
import assert from 'node:assert/strict'
import { runBrowser } from './chromium.mjs'
import { settings, limit, gameInfo } from '../core/config.ts'

function timing() {
  let clock
  const native = performance.now.bind(performance), frame = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = cb=>frame(t=>cb(clock ?? t))
  performance.now = ()=>clock ?? native()
  window.begin = ()=>{
    clock = native()
    document.getElementById('go').click()
    clock += .1
  }
  window.advanceTicks = async (count,hz)=>{
    // 每步最多送 200 ms，避免啟動單機大間隔保護。這不是效能取樣。
    while (count>0) {
      const by=Math.min(count,12)
      clock += by*1000/hz
      count -= by
      await new Promise(resolve=>requestAnimationFrame(resolve))
    }
  }
}

const stage = "document.querySelector('#stage').textContent"
const lit = "!!document.querySelector('#arena.lit')"
export const read = (p,id)=>p.evaluate("document.getElementById('"+id+"').textContent")
export const source = '('+timing.toString()+')()'
export async function waitSetup(p) {
  await p.wait("document.body.classList.contains('picking') && !document.querySelector('#go').hidden",'選擇玩法')
}
export async function start(p,speed=1) {
  await p.evaluate('begin()')
  await p.wait("document.body.classList.contains('fighting')",'開局')
  let tick=0
  return async goal=>{
    assert.ok(goal>tick)
    await p.evaluate('advanceTicks('+((goal-tick)/speed)+','+gameInfo.hz+')')
    tick=goal
    await p.frames(2)
  }
}

async function shrink(page,flat) {
  const p=await page('/?game=block&level=still'+(flat?'&view=2d':''),flat?360:1280,flat?740:720,source)
  try {
    await waitSetup(p)
    if (!flat) await p.wait(lit,'等待繪圖環境')
    assert.equal(await p.evaluate("document.querySelector('#difficulty').value"),'still')
    const advance=await start(p)
    for (const {tick} of settings.stages.slice(1)) {
      await advance(tick-settings.warning-1)
      assert.notEqual(await read(p,'stage'),'即將塌陷')
      await advance(tick-settings.warning)
      assert.equal(await read(p,'stage'),'即將塌陷')
      assert.match(await read(p,'tip'),/紅區/)
      await advance(tick-1)
      assert.equal(await read(p,'stage'),'即將塌陷')
      if (tick===1200) await p.capture(flat?'warning-flat':'warning')
      await advance(tick)
      assert.notEqual(await read(p,'stage'),'即將塌陷')
      await advance(tick+8)
      if (tick===1200) await p.capture(flat?'shrink-flat':'shrink')
      assert.equal(await p.evaluate(lit),!flat)
      assert.equal(await read(p,'aState'),'持鏢')
    }
    await advance(limit-1)
    assert.equal(await read(p,'time'),'01')
    await advance(limit)
    assert.equal(await read(p,'time'),'00')
    assert.equal(await read(p,'verdict'),'平手')
    assert.match(await read(p,'outcome'),/時間到/)
    assert.equal(await read(p,'counter'),'')
    assert.equal(await p.evaluate("(()=>{const b=document.getElementById('banner').getBoundingClientRect(),f=document.getElementById('field').getBoundingClientRect();return b.top>f.top+f.height*.6 && b.bottom<f.bottom})()"),true)
    assert.deepEqual(await p.evaluate('('+checkBanner.toString()+')()'),[])
    await p.capture(flat?'time-flat':'time')
    await p.press('#watch')
    await p.wait(stage+"==='回看'",'完整時限回看')
    const interval=await p.evaluate("[+document.querySelector('#scrub').min,+document.querySelector('#scrub').max]")
    assert.deepEqual(interval,[limit-6*gameInfo.hz,limit])
    await p.press('#endReview')
    await p.wait(stage+"==='終局'",'離開回看')
    assert.equal(await p.evaluate(lit),!flat)
    console.log(flat?'2D 直式':'3D 桌機','通過四次縮圈前後、45 秒終局與最後六秒回看')
  } catch(error) {
    await p.capture('time-error')
    throw error
  } finally { await p.close() }
}

function checkBanner() {
  const rect=id=>document.getElementById(id).getBoundingClientRect()
  const b=rect('banner'), v=rect('field')
  const overlap = ['watch','go','back','pause'].filter(id=>{
    const r=rect(id)
    return Math.min(r.right,b.right)-Math.max(r.left,b.left)>0 && Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top)>0
  })
  if (b.x<v.left-1 || b.right>v.right+1 || b.top<v.top-1 || b.bottom>v.bottom+1) overlap.push('戰場邊界')
  return overlap
}

async function practice(page) {
  const p=await page('/.proxy/?game=block&map=kiln-1&actor=ember&extra=unknown',360,740,source)
  try {
    await waitSetup(p)
    await p.wait(lit,'練習場')
    const info="['gameType','difficulty','island'].map(k=>document.getElementById(k).value)"
    assert.deepEqual(await p.evaluate(info),['block','fixed','island-3'])
    assert.equal(await p.evaluate("document.querySelector('#guide').search"),'?actor=ember&map=kiln-1&game=block&level=fixed')
    await p.press('#guide')
    await p.wait("location.pathname==='/.proxy/gallery.html' && document.querySelector('#join')?.textContent.includes('焰尾')",'進圖鑑')
    await p.press('[data-actor=bolt]')
    await p.press('#join')
    await waitSetup(p)
    await p.wait(lit,'從圖鑑返回')
    assert.deepEqual(await p.evaluate(info),['block','fixed','island-3'])
    assert.equal(await p.evaluate("document.querySelector('#picks [aria-pressed=true]').dataset.actor"),'bolt')
    await p.choose('gameType','duel')
    assert.deepEqual(await p.evaluate(info),['duel','normal','kiln-1'])
    await p.choose('gameType','block')
    const advance=await start(p)
    await advance(100)
    assert.equal(await read(p,'verdict'),'落敗')
    assert.match(await read(p,'outcome'),/去程鏢/)
    assert.match(await read(p,'counter'),/揮砍/)
    await p.evaluate("window.changes=0; new MutationObserver(()=>changes++).observe(document.getElementById('banner'),{childList:true,subtree:true})")
    const failures=[]
    for(const [w,h] of [[360,740],[800,360],[320,568],[568,320],[640,480],[901,540],[1280,720]]) {
      await p.resize(w,h)
      await p.frames(6)
      const issues=await p.evaluate('('+checkBanner.toString()+')()')
      if (issues.length) failures.push([w,h,issues])
      await p.capture('counter-'+w)
    }
    assert.deepEqual(failures,[])
    assert.equal(await p.evaluate('changes'),0,'靜止的終局不應反覆更新報讀文字')
    await p.press('#back')
    await waitSetup(p)
    console.log('格擋練習通過圖鑑往返、局前設定、落敗建議與七種畫幅')
  } finally { await p.close() }
}

if (process.argv.includes('--round')) await runBrowser(false,async ({page})=>{
  await practice(page)
  await shrink(page,false)
  await shrink(page,true)
})
