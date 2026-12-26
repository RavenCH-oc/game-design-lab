// 使用建置後的頁面與真實 WebGL，檢查圖鑑角度、手機畫幅、時間軸和回到遊戲。
import assert from 'node:assert/strict'
import { mkdir,writeFile } from 'node:fs/promises'
import { runBrowser } from './chromium.mjs'
import { motions, ticksOf } from '../cast/motions.mjs'
import { actors } from '../roster.ts'

const folder = new URL('../trials/cast/build/',import.meta.url)
await mkdir(folder,{recursive:true})
async function shot(p,name) {
  await p.frames()
  const {data} = await p.send('Page.captureScreenshot',{format:'png'})
  await writeFile(new URL(name+'.png',folder),Buffer.from(data,'base64'))
}
// 僅比較畫布中央，避免按鈕焦點或選取顏色讓換裝、縮放測試誤判。
async function model(p) {
  await p.frames()
  const {x,y,w,h} = await p.center('#model')
  const side = Math.floor(Math.min(w,h)*.76)
  return (await p.send('Page.captureScreenshot',{format:'png',clip:{
    x:Math.round(x-side/2), y:Math.round(y-side/2), width:side, height:side, scale:1,
  }})).data
}
async function layout(p,w,h,name) {
  await p.resize(w,h)
  if (name) await shot(p,name)
  else await p.frames(2)
  const issues = await p.evaluate(`(() => {
    const controls = [...document.querySelectorAll('button,a,select,input')].filter(el=>el.clientWidth>0)
    const minY = innerHeight > innerWidth && innerWidth <= 960 ? 47 : 0
    const maxX = innerWidth - (innerWidth > innerHeight && innerHeight <= 520 ? 55 : 0)
    return controls.flatMap(el => {
      const b = el.getBoundingClientRect()
      const name = el.id || el.textContent || el.getAttribute('aria-label')
      const top = document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)
      return b.x < 0 || b.y < minY || b.right > maxX+.01 || b.bottom > innerHeight+.01
        || !el.contains(top) || b.width < 43.99 || b.height < 43.99
        ? [name+' '+[b.x,b.y,b.width,b.height].join(' ')] : []
    })
  })()`)
  console.log(w,h,issues)
  assert.deepEqual(issues,[])
}

await runBrowser(false,async ({page}) => {
  const p = await page('/gallery.html?actor=pip',1440,900)
  const value = id => p.evaluate('document.getElementById('+JSON.stringify(id)+').textContent')
  const press = (key,field) => p.evaluate("document.querySelector('[data-"+key+"="+field+"]').click()")
  await p.wait('document.querySelector("#frame").textContent.includes("刻")','角色載入')
  assert.equal(await p.evaluate('document.body.classList.contains("fallback")'),false)
  if (await value('play') === '暫停') await p.click('play')
  const seek = tick => p.evaluate('(()=>{const s=document.getElementById("progress");s.value='+tick+';s.dispatchEvent(new Event("input"))})()')
  await seek(0)
  await layout(p,1440,900,'gallery-desktop')
  for (const id of Object.keys(actors)) {
    await press('actor',id)
    assert.equal(await value('name'),actors[id].name)
    assert.equal(await p.evaluate('document.querySelector("#join").search'),'?actor='+id)
  }
  await layout(p,1280,720,'gallery-laptop')
  await layout(p,360,740,'gallery-phone')
  await press('camera','phone')
  await shot(p,'gallery-actual')
  await p.press('[data-camera=front]')
  await p.press('#home')
  await press('actor','bolt')
  await layout(p,800,360,'gallery-wide')
  await layout(p,320,568,'gallery-small')
  await layout(p,568,320,'gallery-short')
  await layout(p,390,844,'gallery-tall')
  await layout(p,1024,768,'gallery-tablet')
  await layout(p,1024,668,'gallery-short-desktop')
  for (const [w,h] of [[961,666],[961,771],[961,821],[960,960],[768,1024],[360,657],
    [390,656],[640,540],[642,541],[688,344],[689,345],[720,405],[844,390]]) {
    await layout(p,w,h,w===640 ? 'gallery-square' : undefined)
  }
  await p.resize(1200,820)
  const variants = new Set()
  for (const team of ['A','B','C','D']) {
    await press('team',team)
    variants.add(await model(p))
    assert.equal(await p.evaluate('document.querySelector("[data-team][aria-pressed=true]").dataset.team'),team)
  }
  assert.equal(variants.size,4)
  const views = new Set()
  for (const key of ['front','side','back','battle','phone']) {
    await press('camera',key)
    await shot(p,'view-'+key)
    views.add(await model(p))
  }
  assert.equal(views.size,5)
  await p.press('[data-camera=front]')
  await p.press('#home')
  await shot(p,'gesture-start')
  const start = await model(p)
  const mouse = (type,x,y,extra={}) => p.send('Input.dispatchMouseEvent',{type,x,y,...extra})
  await mouse('mousePressed',350,350,{button:'left',clickCount:1})
  await mouse('mouseMoved',475,382,{buttons:1})
  await mouse('mouseReleased',475,382,{button:'left'})
  await shot(p,'gesture-spin')
  const spun = await model(p)
  assert.ok(start !== spun)
  await mouse('mouseWheel',475,382,{deltaX:0,deltaY:-120})
  await shot(p,'gesture-close')
  const close = await model(p)
  assert.ok(spun !== close)
  await p.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2})
  const touch = (type,...xs) => p.send('Input.dispatchTouchEvent',{
    type,touchPoints:xs.map((x,i)=>({x,y:350,id:i+1})),
  })
  await touch('touchStart',320,480)
  await touch('touchMove',350,450)
  await touch('touchEnd')
  await shot(p,'gesture-pinch')
  assert.ok(await model(p) !== close)
  await p.press('#home',true)
  assert.ok(await model(p) === start,'觸控重設鏡頭')
  await p.evaluate('document.querySelector("#model").focus()')
  await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight'})
  await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight'})
  assert.ok(await model(p) !== start,'鍵盤旋轉')
  for (const key of Object.keys(motions)) {
    await press('motion',key)
    await p.frames(2)
    await p.click('step')
    assert.equal(await value('play'),'播放')
    assert.equal(await p.evaluate('document.querySelector("#progress").max'),String(ticksOf(key)))
    assert.equal(await p.evaluate('document.querySelector("#action").value'),key)
  }
  await p.choose('action','throw')
  await seek(8)
  await p.click('step')
  await p.frames()
  assert.equal(await value('frame'),'9 / 14 刻')
  await p.evaluate('document.querySelector("#model").getContext("webgl2").getExtension("WEBGL_lose_context").loseContext()')
  await p.wait('!document.querySelector("#portrait").hidden','WebGL 中斷後回退')
  assert.equal(await p.evaluate('document.querySelector("#join").search'),'?actor=bolt&view=2d')
  await shot(p,'gallery-fallback')
  await p.click('retry')
  await p.frames()
  assert.equal(await p.evaluate('document.querySelector("#portrait").hidden'),true)
  await p.click('join')
  await p.wait("location.pathname==='/' && document.querySelector('#picks [aria-pressed=true]')?.dataset.actor==='bolt'",'沿用所選角色')
  await p.close()
  const q = await page('/.proxy/gallery.html?actor=ember&game=royale&map=grove-1&level=hard&view=2d&other=x',360,740,
    "const get=HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext=function(k,...args){return k==='webgl2'?null:get.call(this,k,...args)}")
  await q.wait("document.body.classList.contains('fallback')",'無 WebGL 顯示角色頭像')
  await layout(q,360,740,'gallery-fallback-phone')
  await layout(q,568,320,'gallery-fallback-wide')
  await layout(q,320,568,'gallery-fallback-small')
  await q.evaluate("document.querySelector('[data-actor=pip]').click()")
  await q.wait("document.querySelector('#portrait img').naturalWidth===384 && document.querySelector('#portrait img').src.includes('pip-')",'回退使用所選角色的大頭像')
  assert.equal(await q.evaluate("document.querySelector('#choices [data-actor=pip] img').naturalWidth"),192)
  const url = await q.evaluate('document.querySelector("#join").href')
  assert.equal(new URL(url).pathname,'/.proxy/')
  assert.equal(new URL(url).search,'?actor=pip&map=grove-1&game=royale&level=hard&view=2d')
  await q.close()
  const r = await page('/gallery.html?actor=bolt',360,740)
  await r.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]})
  await r.wait('document.querySelector("#play").textContent==="播放"','系統偏好變更後暫停')
  await r.navigate('/gallery.html?actor=missing&game=wild&map=missing&level=unknown&view=x')
  await r.wait("document.querySelector('#join').search==='?actor=pip'",'未知參數略過')
  await r.choose('action','throw')
  await r.frames()
  assert.equal(await r.evaluate('document.querySelector("#play").textContent'),'播放')
  assert.equal(await r.evaluate('document.querySelector("#progress").value'),'0')
  await r.close()
})
