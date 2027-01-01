import assert from 'node:assert/strict'
import { runBrowser } from './chromium.mjs'

const stage = "document.getElementById('stage').textContent"
const tick = "document.getElementById('scrub').valueAsNumber"
const go = "document.body.classList.contains('fighting')"
const watch = "!document.getElementById('watch').hidden"
const cue = "document.getElementById('cue').textContent"
const play = "document.getElementById('playback').textContent"
const current = "document.getElementById('aState').textContent"

async function seek(p, t) {
  await p.evaluate("(()=>{const el=document.getElementById('scrub');el.valueAsNumber="+t+";el.dispatchEvent(new Event('input'))})()")
  await p.frames(3)
  assert.equal(await p.evaluate(tick),t)
}

await runBrowser(false, async ({ page }) => {
  const p = await page('/?actor=ember',360,740)
  try {
    await p.enableTouch()
    await p.wait("document.querySelector('#arena.lit')",'回看前的 3D 舞台')
    await p.choose('gameType','throw')
    await p.frames(3)
    await p.press('#go',true)
    await p.wait(go,'投擲練習')
    await p.press('#throw',true)
    await p.wait(watch,'投擲命中的結算')
    const verdict = "document.getElementById('banner').textContent"
    const original = await p.evaluate(verdict)
    assert.match(original,/勝利.*去程/)
    const counts = async () => {
      await p.press('#pause',true)
      await p.wait("!document.getElementById('panel').hidden",'本頁統計')
      const data = await p.evaluate("['gameCount','numbers'].map(id=>document.getElementById(id).textContent)")
      await p.press('#close',true)
      await p.wait(watch,'關閉設定')
      return data
    }
    const initial = await counts()
    assert.equal(initial[0],'1 場')
    await p.press('#watch',true)
    await p.wait(stage+"==='回看'",'進入回看')
    await p.press('#playback',true)
    await p.wait(play+"==='播放'",'觸控暫停')
    const last = await p.evaluate("Number(document.getElementById('scrub').max)")
    assert.ok(last>=39)
    const slider = await p.center('#scrub')
    await p.touch('Start',slider)
    await p.touch('Move',{...slider,x:slider.x-slider.w*.49})
    await p.touch('End')
    await p.frames(4)
    assert.equal(await p.evaluate(tick),0)
    assert.equal(await p.evaluate(current),'持鏢')
    await seek(p,last-38)
    assert.equal(await p.evaluate(current),'蓄力中')
    await p.press('#later',true)
    await p.frames(3)
    assert.equal(await p.evaluate(tick),last-37)
    await p.press('#earlier',true)
    await p.frames(3)
    assert.equal(await p.evaluate(tick),last-38)
    await p.choose('rate','0.25')
    await p.press('#playback',true)
    await p.wait(current+"==='去程'",'四分之一倍速去程鏢')
    await p.resize(800,360,2)
    await p.wait(play+"==='播放'",'旋轉中斷回看')
    await seek(p,last-12)
    assert.equal(await p.evaluate(current),'去程')
    await p.capture('review-landscape')
    await p.resize(360,740,2)
    await p.frames(5)
    assert.equal(await p.evaluate(tick),last-12)
    await p.capture('review-portrait')
    await p.choose('rate','1')
    await p.press('#playback',true)
    await p.wait(play+"==='重播'",'自然播完後停格')
    assert.equal(await p.evaluate(cue),'對手中去程鏢')
    assert.equal(await p.evaluate(current),'勝出')
    await p.press('#playback',true)
    await p.wait(tick+'<'+last,'重播回到起點')
    await p.press('#endReview',true)
    await p.wait(stage+"==='終局'",'返回原結果')
    assert.equal(await p.evaluate(verdict),original)
    assert.deepEqual(await counts(),initial)
    await p.press('#go',true)
    await p.wait(go,'再戰')
    assert.equal(await p.evaluate(watch),false)
    assert.equal(await p.evaluate(current),'持鏢')
    console.log('單機 3D 回看通過觸控拖曳、逐刻、變速、旋轉、重播、統計不變與再戰')
  } catch (error) {
    await p.capture('review-error')
    throw error
  } finally { await p.close() }

  const q = await page('/?view=2d&game=royale&map=aurora-1&level=easy',1280,720)
  try {
    await q.wait("document.body.classList.contains('picking')",'混戰開場')
    await q.press('#go')
    await q.wait(go,'混戰')
    await q.key('KeyA',true)
    await q.wait("!document.querySelector('#notice').hidden",'本人走出邊界')
    await q.key('KeyA',false)
    assert.equal(await q.evaluate(watch),false)
    await q.wait(watch,'跟看至整局結束',53000)
    await q.press('#watch')
    await q.wait(play+"==='重播'",'混戰保留的短片段')
    const death = await q.evaluate(tick)
    assert.ok(death<100, '淘汰之後的其他玩家對戰不得覆寫本人片段')
    assert.equal(await q.evaluate(current),'已淘汰')
    assert.equal(await q.evaluate(cue),'你跌落')
    await q.press('#earlier')
    await q.frames(3)
    assert.notEqual(await q.evaluate(current),'已淘汰')
    await q.send('Input.dispatchKeyEvent',{type:'keyDown',code:'Escape',key:'Escape'})
    await q.send('Input.dispatchKeyEvent',{type:'keyUp',code:'Escape',key:'Escape'})
    await q.wait(stage+"==='終局'",'Esc 關閉')
    await q.press('#back')
    await q.wait("document.body.classList.contains('picking')",'選角清除片段')
    assert.equal(await q.evaluate(watch),false)
    console.log('單機 2D 混戰回看通過先出局、跟看、淘汰前一刻、Esc 和換局')
  } finally { await q.close() }
})
