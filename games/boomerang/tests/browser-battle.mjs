// 實際鍵鼠與多指輸入。畫面標記只讀可見文字和本頁 Canvas 指令，無遊戲後門。
import assert from 'node:assert/strict'
import { runBrowser } from './chromium.mjs'

const audit = `{
  window.timeline = []
  window.tags = {}
  const draw = CanvasRenderingContext2D.prototype.fillText
  CanvasRenderingContext2D.prototype.fillText = function(text,x,y,...rest) {
    if (this.canvas.id==='board') tags[text]={x,y}
    return draw.call(this,text,x,y,...rest)
  }
  window.addEventListener('DOMContentLoaded',()=>{
    for (const id of ['aState','tip','stage','bState','banner']) {
      const el=document.getElementById(id)
      new MutationObserver(()=>timeline.push([id,el.textContent])).observe(el,{subtree:true,childList:true})
    }
  })
}`
const lit = "document.querySelector('#arena.lit #depth')?.width>300 && document.querySelector('#board').height>100"
const inGame = "document.body.classList.contains('fighting')"
const ready = "document.body.classList.contains('picking')"
const sign = (id,value) => 'timeline.some(([k,v])=>k==='+ JSON.stringify(id)+' && v.includes('+JSON.stringify(value)+'))'
const point = (id,dx,dy) => ({...id,x:id.x+dx,y:id.y+dy})
async function responsive(p,selectors,w,h) {
  const top = w<h ? 47 : 0, right = w<h ? 0 : 55
  for (const sel of selectors) {
    const r = await p.center(sel)
    const label = sel+' '+w+'×'+h+' '+JSON.stringify(r)
    assert.ok(r.active,label+' 不可點')
    assert.ok(r.h>=43.99 && r.w>=43.99,label+' 範圍不足')
    assert.ok(r.y-r.h/2 >= top-.1 && r.y+r.h/2 <= h+.1 && r.x-r.w/2 >= -.1 && r.x+r.w/2 <= w-right+.1,
      label+' 越過保留區')
  }
}

async function desktop(page) {
  const p = await page('/',1280,720,audit)
  try {
    await p.wait(lit,'正交戰場')
    await p.wait(ready,'角色選擇')
    await p.press('#next')
    await p.wait("document.body.dataset.map==='grove-1'",'下一座島')
    await p.press('#previous')
    await p.wait("document.body.dataset.map==='harbor-1'",'上一座島')
    for (const id of ['bolt','ember','pip']) {
      await p.press('[data-actor="'+id+'"]')
      await p.wait("document.querySelector('#aFace').src.includes('"+id+"-')",'造型 '+id)
      await p.frames(3)
    }
    for (const id of ['grove-1','kiln-1','aurora-1','island-3','harbor-1']) {
      await p.choose('island',id)
      await p.wait("document.body.dataset.map==='"+id+"'",id)
      await p.frames(3)
      assert.equal(await p.evaluate(lit),true)
    }
    await p.choose('difficulty','still')
    await p.press('#go')
    await p.wait(inGame,'桌機開場')
    await p.frames(4)
    const initial = await p.evaluate("tags['你']")
    await p.key('KeyD',true)
    await p.wait("tags['你'].x>"+(initial.x+8),'按下 D 靠近燈塔')
    await p.key('KeyD',false)
    await p.mouse('mouseMoved',1010,350)
    await p.key('KeyQ',true)
    await p.wait(sign('tip','修正'),'Q 落點提示')
    await p.capture('desk-q')
    await p.key('KeyQ',false)
    await p.wait(sign('aState','衝刺中'),'Q 放開施放')
    await p.wait("document.querySelector('#aState').textContent==='持鏢'",'衝刺結束')
    await p.press('#pause')
    await p.wait("!document.querySelector('#back').hidden",'暫停選角')
    await p.press('#back')
    await p.wait(ready,'回局前')
    await p.press('#go')
    await p.wait(inGame,'投擲測試')
    await p.frames()
    const click = async (button,x,y) => {
      await p.mouse('mousePressed',x,y,button)
      await p.mouse('mouseReleased',x,y,button)
    }
    await click('left',1020,350)
    await p.wait(sign('aState','鏢落地'),'投擲撞柱')
    await p.capture('desk-wall')
    await click('right',1020,350)
    await p.wait(sign('aState','踢擊中'),'無鏢近戰')
    await p.frames(5)
    await click('left',1020,350)
    await p.wait(sign('aState','召回中'),'開始召回')
    await p.capture('desk-recall',0)
    await p.wait(sign('tip','已召回'),'收回武器')
    await click('right',1020,350)
    await p.wait(sign('aState','格擋中'),'持鏢近戰')
    await p.press('#menu')
    await p.wait("!document.querySelector('#panel').hidden",'畫質面板')
    await p.choose('detail','low')
    await p.wait(lit,'低畫質 3D')
    await p.choose('detail','2d')
    await p.wait("!document.querySelector('#depth')",'主動切到 2D')
    await p.click('close')
    await p.capture('desk-2d')
    await p.click('menu')
    await p.choose('detail','high')
    await p.wait(lit,'恢復 3D')
    await p.evaluate("document.querySelector('#depth').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()")
    await p.wait("!document.querySelector('#depth') && document.querySelector('#renderNote').textContent.includes('2D')",'裝置中斷自動回退')
    await p.choose('detail','low')
    await p.wait(lit,'裝置中斷後重試')
    await p.choose('start','throw')
    await p.wait(ready,'投擲練習')
    await p.press('#go')
    await p.wait(inGame,'練習開始')
    await p.frames()
    const field = await p.center('#field')
    const zoom = Math.min(field.w/19.8,field.h/10.9)
    await click('left',field.x+zoom*2.9,field.y-zoom*(.18+1.35*.74))
    await p.wait("document.querySelector('#banner strong').textContent==='勝利'",'訓練擊中並勝利')
    await p.capture('desk-win')
    await p.press('#back')
    await p.wait(ready,'勝利後換圖')
    await p.choose('gameType','royale')
    assert.equal(await p.evaluate("document.querySelector('#difficulty').value"),'easy')
    await p.choose('island','aurora-1')
    await p.choose('difficulty','still')
    await p.press('#go')
    await p.wait(inGame,'四人開場')
    await p.frames()
    await p.key('KeyA',true)
    await p.wait("!document.querySelector('#notice').hidden",'主動走出邊界，進入跟看')
    await p.key('KeyA',false)
    const first = await p.evaluate("document.querySelector('#notice').textContent")
    await p.press('#notice')
    await p.frames()
    const next = await p.evaluate("document.querySelector('#notice').textContent")
    assert.notEqual(first,next)
    await p.capture('desk-watch')
    assert.equal(await p.evaluate(lit),true)
    console.log('桌機通過五島、三角色、移動、Q、投擲、踢擊、召回、格擋、畫質切換、失去裝置、勝利與混戰跟看')
  } catch (error) {
    console.error(await p.evaluate("[document.body.className,timeline.slice(-12),document.querySelector('#renderNote').textContent]"))
    await p.capture('battle-error')
    throw error
  } finally { await p.close() }
}

async function mouseButtons(page) {
  const p=await page('/?view=2d&level=still',1280,720,audit)
  try {
    await p.wait(ready,'滑鼠多鍵測試')
    await p.press('#menu')
    const binding='#bindings button:nth-child(2)'
    await p.evaluate("document.getElementById('bindings').scrollIntoView({block:'center'})")
    await p.frames()
    await p.press(binding)
    await p.evaluate("document.getElementById('keyNote').scrollIntoView({block:'center'})")
    await p.frames()
    await p.press('#keyNote')
    assert.match(await p.evaluate("document.querySelector('#bindings button:nth-child(2)').textContent"),/左鍵/)
    await p.evaluate("document.getElementById('panel').scrollTop=0")
    await p.frames()
    await p.press('#close')
    await p.wait(ready,'改綁左移為滑鼠左鍵')
    await p.press('#go')
    await p.wait(inGame,'多鍵開場')
    const at = () => p.evaluate("tags['你'].x")
    const button=(down,button,buttons)=>p.send('Input.dispatchMouseEvent',{
      type:down?'mousePressed':'mouseReleased',button,buttons,x:642,y:377,clickCount:1,
    })
    const wait = ms=>p.evaluate('new Promise(r=>setTimeout(r,'+ms+'))')
    await p.evaluate("window.chords=[];for(const k of ['pointerdown','pointermove','pointerup'])window.addEventListener(k,e=>chords.push([k,e.button,e.buttons]))")
    for (const first of ['left','right']) {
      const second=first==='left'?'right':'left'
      const x=await at()
      await button(true,first,first==='left'?1:2)
      await button(true,second,3)
      await wait(110)
      await button(false,'left',2)
      await wait(185)
      const stopped=await at()
      await wait(100)
      const held=await at()
      await button(false,'right',0)
      await wait(160)
      const released=await at()
      console.log('多鍵',first,await p.evaluate('window.chords.splice(0)'),x,stopped,held,released)
      assert.ok(stopped<x-1,'左鍵按住時應有移動')
      assert.ok(Math.abs(stopped-held)<0.01 && Math.abs(held-released)<0.01,'放掉移動鍵要煞停')
      assert.ok(await p.evaluate(sign('aState','格擋中')),'第二個滑鼠按鍵也能出招')
      await p.evaluate('timeline.length=0')
    }
    console.log('左移和揮砍分別先按，放手後持續靜止')
  } finally { await p.close() }
}

async function mobile(page) {
  const p = await page('/?actor=ember&level=easy',360,740,audit)
  try {
    await p.enableTouch()
    await p.wait(lit,'手機圖層')
    await p.frames()
    for (const [w,h] of [[360,740],[800,360],[390,844],[844,390],[360,740]]) {
      await p.resize(w,h,2)
      await p.frames(4)
      await responsive(p,['#guide','#menu','#previous','#island','#next','[data-actor="pip"]','[data-actor="bolt"]',
        '[data-actor="ember"]','#gameType','#difficulty','#online','#go'],w,h)
    }
    await p.press('[data-actor="bolt"]',true)
    await p.wait("document.querySelector('#aFace').src.includes('bolt-')",'手機換角')
    await p.choose('difficulty','still')
    await p.press('#go',true)
    await p.wait(inGame,'直式開場')
    await p.frames()
    await responsive(p,['#pause','#throw','#melee','#dash','#moveZone'],360,740)
    const stick = await p.center('#stick'), skill = {...await p.center('#throw'),id:2}
    const initial = await p.evaluate("tags['你']")
    await p.touch('Start',stick)
    await p.touch('Move',point(stick,30,0))
    await p.touch('Start',point(stick,30,0),skill)
    await p.touch('Move',point(stick,30,0),point(skill,-32,-94))
    await p.wait("document.querySelector('#skills.aiming') && tags['你'].x>"+(initial.x+2),'雙指移動中瞄準')
    await p.capture('touch-throw',0)
    await p.touch('End')
    await p.wait(sign('aState','去程'),'放開投擲')
    await p.wait("document.querySelector('#aState').textContent==='持鏢' || document.querySelector('#aState').textContent==='鏢落地'",'停穩')
    const dash=await p.center('#dash')
    await p.touch('Start',dash)
    await p.touch('Move',point(dash,-55,-60))
    await p.wait(sign('tip','修正'),'觸控拉動衝刺')
    await p.capture('touch-dash',0)
    await p.resize(800,360,2)
    await p.frames(5)
    await p.wait("!document.querySelector('#skills.aiming') && !document.querySelector('#stick.pressed') && !document.querySelector('#go').hidden",'轉向清空手勢')
    await p.touch('Cancel')
    await p.press('#back',true)
    await p.wait(ready,'轉向回選角')
    await p.choose('gameType','throw')
    await p.press('#go',true)
    await p.wait(inGame,'橫式開場')
    await p.frames(4)
    await responsive(p,['#pause','#throw','#melee','#dash','#moveZone'],800,360)
    await p.press('#throw',true)
    await p.wait("document.querySelector('#banner strong').textContent==='勝利'",'橫式點投')
    await p.capture('touch-win')
    assert.equal(await p.evaluate(lit),true)
    console.log('手機通過安全區、實際多指、DPR 2、移動中拖放、旋轉中止與點投勝利')
  } catch (error) {
    console.error(await p.evaluate("[document.body.className,timeline.slice(-12)]"))
    await p.capture('mobile-error')
    throw error
  } finally { await p.close() }
}

await runBrowser(false, async ({page,origin}) => {
  const license=await fetch(origin+'/assets/THREE-LICENSE.txt')
  assert.equal(license.status,200)
  assert.match(await license.text(),/three\.js authors/)
  for (const path of ['/package.json','/core/engine.ts','/play.mjs','/.proxy/server.ts']) {
    assert.equal((await fetch(origin+path)).status,404)
  }
  if (process.argv.includes('--mouse-only')) return mouseButtons(page)
  if (!process.argv.includes('--phone-only')) {
    await desktop(page)
    await mouseButtons(page)
  }
  if (!process.argv.includes('--desktop-only')) await mobile(page)
})
