import assert from 'node:assert/strict'
import { runBrowser } from './chromium.mjs'
import { source, read, start, waitSetup } from './browser-round.mjs'
import { seek } from './browser-examples.mjs'

const speed="['pace','slow'].map(id=>document.getElementById(id).getAttribute('aria-pressed'))"
async function training(page,mobile) {
  const width=mobile?360:1280
  const p=await page('/?game=block&actor=ember',width,mobile?740:720,source)
  const press=id=>p.press('#'+id,mobile)
  async function aim(button,forward=true) {
    const x=forward?805:335,y=355
    await p.mouse('mouseMoved',x,y)
    await p.mouse('mousePressed',x,y,button)
    await p.mouse('mouseReleased',x,y,button)
  }
  const melee=()=>mobile?press('melee'):aim('right')
  const throwBlade=()=>mobile?press('throw'):aim('left')
  try {
    if (mobile) await p.enableTouch()
    await waitSetup(p)
    await p.wait("!!document.querySelector('#arena.lit')",'練習場')
    assert.match(await read(p,'route'),/中線/)
    assert.deepEqual(await p.evaluate(speed),['false','false'])
    await press('pace')
    assert.deepEqual(await p.evaluate(speed),['true','true'])
    await p.capture('practice-'+width)
    let advance=await start(p,.25)
    await advance(38)
    assert.equal(await read(p,'stage'),'慢放')
    assert.equal(await read(p,'bState'),'蓄力中')
    await advance(39)
    assert.equal(await read(p,'bState'),'去程')
    await advance(46)
    await melee()
    await advance(57)
    assert.equal(await read(p,'verdict'),'落敗')
    assert.match(await read(p,'counter'),/揮砍早了 1 刻/)
    await p.capture('early-'+width)
    await press('watch')
    await p.wait("document.querySelector('#stage').textContent==='回看'",'回看建議')
    for (const t of [47,48,56,57,50]) {
      await seek(p,t)
      assert.equal((await read(p,'cue'))==='建議揮砍',t>=48 && t<57)
    }
    await p.capture('practice-review-'+width)
    await press('endReview')
    await p.wait("document.querySelector('#stage').textContent==='終局'",'退出回看')
    if(!mobile) {
      advance=await start(p,.25)
      await advance(49)
      await aim('right',false)
      await advance(57)
      assert.match(await read(p,'counter'),/時機對了/)
    }
    advance=await start(p,.25)
    await advance(49)
    await melee()
    await advance(54)
    assert.equal(await read(p,'bState'),'鏢落地')
    await p.capture('block-success-'+width)
    await advance(57)
    await throwBlade()
    await advance(84)
    assert.equal(await read(p,'verdict'),'勝利')
    assert.equal(await read(p,'counter'),'')
    await press('back')
    await waitSetup(p)
    await p.choose('gameType','dash')
    assert.match(await read(p,'route'),/衝出/)
    assert.deepEqual(await p.evaluate(speed),['true','true'])
    const dash=async()=>{
      if(mobile) await press('dash')
      else {
        await p.mouse('mouseMoved',800,465)
        await p.key('ShiftLeft',true)
        await p.key('ShiftLeft',false)
      }
    }
    advance=await start(p,.25)
    await advance(1)
    await dash()
    await advance(12)
    assert.match(await read(p,'counter'),/別等落地/)
    advance=await start(p,.25)
    await advance(1)
    await dash()
    await advance(5)
    if(mobile) await melee()
    else {
      await p.mouse('mousePressed',805,465,'right')
      await p.mouse('mouseReleased',805,465,'right')
    }
    await advance(10)
    assert.equal(await read(p,'verdict'),'勝利')
    assert.match(await read(p,'outcome'),/揮砍/)
    await press('back')
    await waitSetup(p)
    await p.choose('gameType','duel')
    assert.deepEqual(await p.evaluate(speed),['false','false'])
    assert.equal(await p.evaluate("document.getElementById('pace').hidden"),true)
    await p.choose('gameType','block')
    await press('menu')
    await p.evaluate("document.getElementById('slow').scrollIntoView({block:'center'})")
    await p.frames()
    await press('slow')
    await press('close')
    await waitSetup(p)
    assert.deepEqual(await p.evaluate(speed),['false','false'])
    advance=await start(p)
    await advance(57)
    assert.match(await read(p,'counter'),/鏢到中線/)
    console.log(width,'練習速度、太早與逐刻建議、揮砍格擋接反投、衝刺連斬和切回普通對戰通過')
  } catch(error) {
    console.log(await p.evaluate("['stage','aState','bState','verdict','outcome','tip','counter','cue'].map(k=>document.getElementById(k).textContent)"))
    await p.capture('practice-error-'+width)
    throw error
  } finally { await p.close() }
}
await runBrowser(false,async({page})=>{
  await training(page,false)
  await training(page,true)
})
