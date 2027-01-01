import assert from 'node:assert/strict'
import { createBot, createState, step, view } from '../index.ts'
import { createRoyaleCandidate } from '../ai/royale-candidate.ts'
import { battleFit, screenPoint } from '../ui/projection.ts'
import { runBrowser } from './chromium.mjs'

const pick="document.body.classList.contains('picking')"
const panel="!document.getElementById('panel').hidden"
const eligible="!document.getElementById('wideChoice').hidden"
const checked="document.getElementById('wide').checked"
const route="document.getElementById('route').textContent"
const url='/?map=harbor-1&game=royale&level=normal'
function trace() {
  const ctx = CanvasRenderingContext2D.prototype, reset = ctx.resetTransform, text = ctx.fillText
  ctx.resetTransform = function () {
    if (this.canvas.id==='board') window.labels=[]
    return reset.call(this)
  }
  ctx.fillText = function (value,x,y,...rest) {
    if (this.canvas.id==='board') window.labels.push({value,x,y})
    return text.call(this,value,x,y,...rest)
  }
  // 只觀察連線公開設定和是否有額外試驗欄位。
  const Base = window.WebSocket
  window.WebSocket = class Socket extends Base {
    constructor(...args) {
      super(...args)
      this.addEventListener('message',event=>{
        const data=JSON.parse(event.data)
        if (data.type!=='world') return
        window.roomSetup=data.setup
        window.syncMode=data.mode
        window.tick=data.world.tick
      })
    }
    send(raw) {
      const data=JSON.parse(raw)
      if (data.setup) window.hasTrial=['wide','bots','flank'].some(k=>Object.hasOwn(data,k)||Object.hasOwn(data.setup,k))
      return super.send(raw)
    }
  }
}

// 依介面的局前種子及策略種子直接運算，比較畫面實際落點，避免只測開關文字。
function atTick(count,wide) {
  const seed=42
  let s=createState(seed,'duel','C150','harbor-1',4)
  const bots=s.players.slice(1).map(p=>(wide ? createRoyaleCandidate : createBot)(
    Math.imul(seed+(p.team-2)*947,2654435761),'normal'))
  for (let i=0;i<count;i++) {
    const frame=Object.fromEntries(s.players.slice(1).map((p,j)=>[p.id,bots[j](view(s,p.id))]))
    s=step(s,frame).state
  }
  return s.players.map(p=>p.pos)
}

async function positions(page,wide) {
  const p=await page(url,1280,720,'('+trace.toString()+')()')
  try {
    await p.wait(pick+" && !!document.querySelector('#arena.lit')",'普通混戰局前')
    await p.press('#menu')
    await p.wait(panel+' && '+eligible,'找到混戰設定')
    assert.equal(await p.evaluate(checked),false)
    if (wide) {
      await p.press('#wide')
      await p.wait(pick,'勾選試驗後回到選角')
      assert.match(await p.evaluate(route),/試驗/)
      assert.match(await p.evaluate("document.getElementById('guide').href"),/bots=flank/)
      await p.press('#menu')
      await p.wait(panel+' && '+checked,'勾選保留')
    }
    await p.press('#step')
    await p.wait("!document.getElementById('advance').hidden",'單機混戰逐步')
    await p.evaluate("(()=>{ for(let i=1;i<30;i++) document.getElementById('advance').click() })()")
    await p.frames(6)
    assert.equal(await p.evaluate("document.getElementById('stage').textContent"),'30 刻')
    const {box,labels}=await p.evaluate(`(()=>{
      const r=document.getElementById('field').getBoundingClientRect()
      const b=document.getElementById('board').getBoundingClientRect()
      return {box:{x:r.x-b.x,y:r.y-b.y,width:r.width,height:r.height},labels:window.labels}
    })()`)
    const cam=battleFit(box,false,false)
    const positions=atTick(30,wide)
    assert.equal(labels.length,4)
    for (const [index,label] of labels.entries()) {
      const foot=screenPoint(cam,positions[index])
      assert.ok(Math.abs(label.x-foot.x)<0.001)
      assert.ok(Math.abs(label.y-(foot.y-cam.zoom*(1.34+.23*cam.tilt)))<0.001)
    }
    await p.capture(wide?'flank':'direct')
    await p.press('#menu')
    await p.wait(panel,'開始後的設定')
    assert.equal(await p.evaluate(eligible),false)
    return positions
  } catch(error) {
    await p.capture('flank-error')
    throw error
  } finally { await p.close() }
}

async function options(page,pass) {
  const p=await page(url+'&bots=flank&view=2d',360,740,'('+trace.toString()+')()')
  try {
    await p.enableTouch()
    await p.wait(pick+' && '+checked,'網址明示開啟')
    await p.press('#menu',true)
    await p.wait(panel+' && '+eligible,'手機設定')
    const hit=await p.center('#wideChoice')
    assert.ok(hit.h>=44 && hit.active)
    await p.capture('flank-option')
    await p.press('#wideChoice',true)
    await p.wait(pick+' && !'+checked,'手機點說明即可關閉')
    await p.choose('difficulty','hard')
    await p.press('#menu',true)
    await p.wait(panel,'困難沒有開場實驗')
    assert.equal(await p.evaluate(eligible),false)
    await p.press('#close',true)
    await p.wait(pick,'回局前換圖')
    await p.choose('island','kiln-1')
    await p.press('#menu',true)
    await p.wait(panel+' && '+eligible,'赤陶窯尋路')
    await p.press('#wide',true)
    await p.wait(pick+' && '+checked,'有坑地圖尋路試驗')
    assert.match(await p.evaluate(route),/尋路/)
    await p.choose('gameType','duel')
    assert.equal(await p.evaluate(checked),false)
    assert.doesNotMatch(await p.evaluate("document.getElementById('guide').href"),/bots=flank/)
    await p.press('#menu',true)
    await p.wait(panel,'單挑保護')
    assert.equal(await p.evaluate(eligible),false)
    await p.press('#close',true)
    await p.wait(pick,'單挑返回')
    await p.navigate('/?map=kiln-1&game=royale&bots=flank&view=2d')
    await p.wait(pick+' && '+checked,'省略難度時依簡單混戰啟用坑角尋路')
    assert.equal(await p.evaluate("document.getElementById('difficulty').value"),'easy')
    assert.match(await p.evaluate("document.getElementById('guide').href"),/level=easy&bots=flank/)
    await p.press('#guide',true)
    await p.wait("location.pathname.endsWith('gallery.html') && document.getElementById('join')?.textContent.includes('皮普')",'圖鑑保留試驗設定')
    await p.press('#join',true)
    await p.wait(pick+' && '+checked,'返回後仍是簡單尋路試驗')
    assert.match(await p.evaluate(route),/尋路/)
    await p.navigate(url+'&bots=flank&view=2d')
    await p.wait(pick+' && '+checked,'重開混戰試驗')
    await p.press('#online',true)
    await p.wait("document.querySelector('#lobby').open",'切到網路版')
    await p.choose('party','4-1')
    await p.evaluate("document.getElementById('password').value="+JSON.stringify(pass)+";void 0")
    await p.press('#create',true)
    await p.wait("!!window.roomSetup && !document.querySelector('#ready').hidden",'建立單人加三 AI 連線房')
    assert.deepEqual(await p.evaluate('[roomSetup,syncMode,hasTrial]'),
      [{mapId:'harbor-1',seats:4,humans:1,level:'normal'},'D+',false])
    await p.press('#ready',true)
    await p.wait('window.tick>=30','連線房使用原本 AI 設定')
    await p.click('leave')
  } finally { await p.close() }
}

await runBrowser(false,async ({page,pass})=>{
  const base=await positions(page,false), trial=await positions(page,true)
  assert.deepEqual(base[0],trial[0])
  assert.notDeepEqual(base.slice(1),trial.slice(1))
  await options(page,pass)
  console.log('混戰控制／候選第 30 刻四席座標與核心符合，觸控、地圖、單挑及真 WS 混合房隔離通過')
})
