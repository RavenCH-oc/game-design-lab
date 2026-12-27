import assert from 'node:assert/strict'
import { runBrowser } from './chromium.mjs'

const panel = "!document.getElementById('panel').hidden"
const ready = "document.body.classList.contains('picking')"
const playing = "document.body.classList.contains('reviewing')"
const demo = "document.getElementById('screenCase')"
const note = "document.getElementById('caseNote').textContent"

// 即使網路已經收到資料，仍可能在切換狀態後才交給呼叫者。
function delayCases() {
  const load=window.fetch
  window.waiters=[]
  window.fetch=async (...args)=>{
    if (!String(args[0]).endsWith('.json')) return load(...args)
    const file=await load(...args)
    const body=await file.text()
    const ok=await new Promise(resolve=>window.waiters.push(resolve))
    return new Response(ok?body:'',{status:ok?200:503})
  }
}

async function stepToEnd(p) {
  await p.press('#menu')
  await p.wait(panel,'打開設定')
  await p.press('#step')
  await p.wait("!document.getElementById('advance').hidden",'進入逐刻練習')
  await p.evaluate("(()=>{for(let i=0;i<55;i++) document.getElementById('advance').click()})()")
  await p.frames()
  assert.equal(await p.evaluate("document.getElementById('stage').textContent"),'56 刻')
  await p.press('#advance')
  await p.wait("!document.getElementById('watch').hidden",'逐刻進入結算')
  const choices = "['watch','back','go','advance'].map(k=>!document.getElementById(k).hidden)"
  assert.deepEqual(await p.evaluate(choices),[true,true,true,false])
  await p.press('#watch')
  await p.wait(playing,'逐刻練習回看')
  await p.press('#endReview')
  await p.wait('!'+playing,'離開回看')
  assert.deepEqual(await p.evaluate(choices),[true,true,true,false])
  await p.press('#menu')
  assert.equal(await p.evaluate("document.getElementById('step').disabled"),true)
  await p.press('#close')
  await p.frames()
  await p.press('#back')
  await p.wait(ready,'回到選角')
}

async function stale(p) {
  const request=async n=>{
    await p.press('#screenCase')
    await p.wait('window.waiters.length==='+n,'收到合成戰例，延後回傳')
    assert.equal(await p.evaluate(demo+'.disabled'),true)
  }
  async function finish(ok) {
    await p.evaluate('window.waiters.shift()('+ok+')')
    await p.frames()
  }
  await p.press('#menu')
  await p.wait(panel,'播放前的設定')
  await p.press('#leaveSeries')
  assert.equal(await p.evaluate("document.getElementById('preferences').disabled"),false)
  await request(1)
  await p.press('#close')
  await p.wait(ready,'關閉設定')
  await p.press('#menu')
  await p.wait(panel,'重新進入相同設定')
  assert.equal(await p.evaluate(demo+'.disabled'),false)
  await request(2)
  await finish(true)
  assert.equal(await p.evaluate(panel+' && !'+playing+' && '+demo+'.disabled'),true)
  await p.choose('brake','B90')
  await finish(true)
  assert.equal(await p.evaluate(panel+' && !'+playing+' && !'+demo+'.disabled'),true)
  assert.doesNotMatch(await p.evaluate(note),/載入/)
  await request(1)
  await p.choose('example','double')
  await finish(false)
  assert.doesNotMatch(await p.evaluate(note),/載入/)
  await request(1)
  await finish(false)
  assert.match(await p.evaluate(note),/未能載入/)
  await request(1)
  await finish(true)
  await p.wait(playing,'重新下載成功')
  assert.equal(await p.evaluate("document.body.dataset.map"),'island-3')
  await p.press('#endReview')
  await p.wait(ready,'仍能正常返回')
}

async function interactive(p) {
  await p.press('#menu')
  await p.wait(panel,'重新綁定時使用組件')
  const key = "document.querySelector('#bindings button').textContent"
  const original = await p.evaluate(key)
  async function click(s) {
    await p.evaluate("document.querySelector("+JSON.stringify(s)+").scrollIntoView({block:'center'})")
    await p.frames()
    await p.press(s)
  }
  for (const choice of ['#effects','#vibration','#stats summary']) {
    await click('#bindings button')
    assert.match(await p.evaluate(key),/請按鍵/)
    await click(choice)
    await p.send('Input.dispatchKeyEvent',{type:'keyDown',code:'Escape',key:'Escape'})
    await p.send('Input.dispatchKeyEvent',{type:'keyUp',code:'Escape',key:'Escape'})
    assert.equal(await p.evaluate(key),original)
  }
  assert.equal(await p.evaluate("localStorage.getItem('boomerang.keys.v1')"),null)
}

await runBrowser(false,async ({page})=>{
  const errors=[]
  for (const test of [stepToEnd,stale,interactive]) {
    const p=await page('/?view=2d&game='+(test===stepToEnd?'block':'duel'),1280,720,'('+delayCases.toString()+')()')
    try {
      await p.wait(ready,'等待單機選角')
      await test(p)
      console.log(test.name,'通過')
    } catch(error) {
      await p.capture('panel-'+test.name)
      console.error(test.name,error.message)
      errors.push(test.name)
    } finally { await p.close() }
  }
  assert.deepEqual(errors,[])
})
