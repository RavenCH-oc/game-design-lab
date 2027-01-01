// 只固定瀏覽器幀時鐘，用原介面開局、切換與觸控。兩種模式共用相同的向前移動。
import assert from 'node:assert/strict'
import { runBrowser } from './chromium.mjs'
import { source, start, waitSetup, read } from './browser-round.mjs'

async function test(page,mobile) {
  const w=mobile?360:1280
  const p=await page('/?level=master&map=harbor-1&actor=ember',w,mobile?740:720,source)
  const press=async id=>{
    if (!(await p.center('#'+id)).active) {
      await p.evaluate("document.getElementById('"+id+"').scrollIntoView({block:'center'})")
      await p.frames()
    }
    await p.press('#'+id,mobile)
    await p.frames()
  }
  const opened="!document.getElementById('panel').hidden"
  const menu=async()=>{await press('menu'); await p.wait(opened,'選單')}
  const reset=async()=>{await press('reset');await waitSetup(p);await menu()}
  const check=async mode=>{
    assert.ok(await p.evaluate("document.getElementById('"+mode+"').getAttribute('aria-pressed')==='true'"))
    assert.equal(await read(p,'gameCount'),'0 場')
    assert.deepEqual(await p.evaluate("['island','difficulty','radius','strategy','brake'].map(k=>document.getElementById(k).value)"),
      ['harbor-1','master','B','original','C150'])
  }
  const mark=()=>read(p,'masterMark')
  const close=async()=>{await press('close');await waitSetup(p)}
  const forward=async()=>{
    const run=await start(p)
    await run(2)
    if (mobile) {
      const pos=await p.center('#stick')
      await p.touch('Start',pos)
      await p.touch('Move',{x:pos.x,y:pos.y-62})
    } else await p.key('KeyD',true)
    await run(205)
    if (mobile) await p.touch('End')
    else await p.key('KeyD',false)
    await p.frames()
    return run
  }
  let stage='進入'
  try {
    if(mobile) await p.enableTouch()
    await waitSetup(p)
    await p.wait("!!document.querySelector('#arena.lit')",'立體畫面')
    await menu()
    await press('S2')
    await check('M0')
    await p.choose('seedMode','same')
    await press('M1')
    await check('M1')
    await p.capture('master-panel-'+w)
    for(const id of ['kick','skip']){
      stage=id+' 戰例'
      await press(id+'Demo')
      await p.wait("document.getElementById('stage').textContent==='戰例'",stage)
      assert.equal(await mark(),id==='kick'?'M0 有踢':'M0 不踢')
      assert.equal(await read(p,'duelMark'),'S2 · P2 · B 0.58 m · #4001')
      assert.equal(await read(p,'moment'),'第 116 刻')
      await press('later')
      assert.equal(await read(p,'moment'),'第 117 刻')
      if (id==='kick') assert.match(await read(p,'reading'),/回程 · 命中\n0.569 m/)
      else assert.doesNotMatch(await read(p,'reading'),/命中/)
      await p.capture('master-'+id+'-'+w)
      await press('endReview')
      await waitSetup(p)
      await menu()
      await check('M1')
    }
    stage='舊戰例不混標'
    await press('screenCase')
    await p.wait("document.getElementById('stage').textContent==='戰例'",stage)
    assert.equal(await mark(),'')
    await press('endReview')
    await waitSetup(p)
    await menu()
    await check('M1')
    stage='禁揮砍實戰'
    await close()
    const run=await forward()
    assert.match(await mark(),/^M1 禁刀 ×[1-9]/)
    assert.equal(await read(p,'duelMark'),'S2 · P2 · B 0.58 m · #42')
    await p.capture('master-live-'+w)
    if(mobile) {
      const origin=await p.center('#stick')
      await p.touch('Start',origin)
      await p.touch('Move',{x:origin.x+62,y:origin.y})
    } else await p.key('KeyS',true)
    await run(485)
    if (mobile) await p.touch('End')
    else await p.key('KeyS',false)
    await p.wait("!document.getElementById('watch').hidden",'結算')
    const counter=await mark()
    assert.match(counter,/^M1 禁刀 ×[1-9]/)
    stage='回看與再戰'
    await press('watch')
    await p.wait("document.getElementById('stage').textContent==='回看'",'回看')
    await p.evaluate("(()=>{let r=document.getElementById('scrub');r.value=200;r.dispatchEvent(new Event('input'))})()")
    await p.frames()
    assert.match(await mark(),/^M1 禁刀 ×[1-9]/)
    await press('endReview')
    await p.frames()
    const again=await start(p)
    await again(2)
    assert.equal(await mark(),'M1 禁刀 ×0')
    await press(mobile?'pause':'menu')
    assert.ok(await p.evaluate("document.getElementById('duelLab').hidden"))
    await reset()
    await check('M1')
    await press('M0')
    await close()
    await forward()
    assert.equal(await mark(),'M0 原版')
    assert.equal(await read(p,'stage'),'終局')
    await press('back')
    await waitSetup(p)
    await menu()
    await press('M1')
    await p.choose('seedMode','normal')
    await p.frames()
    const seed=Number((await read(p,'seedLabel')).split(' ')[1])
    await close()
    const next=await start(p)
    await next(3)
    assert.equal(await mark(),'M1 禁刀 ×0')
    assert.ok((await read(p,'duelMark')).endsWith('#'+seed))
    await press(mobile?'pause':'menu')
    await reset()
    assert.equal(await read(p,'seedLabel'),'種子 '+(seed+1))
    stage='清除'
    await press('S3')
    assert.equal(await mark(),'')
    await press('S2')
    await check('M0')
    await press('M1')
    await p.choose('mode','hard')
    await waitSetup(p)
    await p.frames()
    assert.equal(await mark(),'')
    await menu()
    assert.ok(await p.evaluate("document.getElementById('masterTrial').hidden"))
    await p.choose('mode','master')
    await waitSetup(p)
    await menu()
    await check('M0')
    await press('M1')
    await press('leaveSeries')
    assert.equal(await mark(),'')
    await press('enterSeries')
    await press('S2')
    await check('M0')
    await press('M1')
    await close()
    for (const game of ['block','royale']) {
      await p.choose('gameType',game)
      await waitSetup(p)
      await p.frames()
      assert.equal(await mark(),'')
      await p.choose('gameType','duel')
      await waitSetup(p)
      await menu()
      await press('S2')
      await check('M0')
      await press('M1')
      await close()
    }
    await menu()
    await press('restoreDuel')
    assert.equal(await mark(),'')
    assert.equal(await p.evaluate("document.getElementById('radius').value"),'A')
    console.log(w,'兩個戰例、禁刀計數、同種子攻防、回看、再戰、換種、難度與退出通過',counter)
  } catch(e) {
    console.error(w,stage,await mark(),await read(p,'reading'))
    await p.capture('master-error-'+w)
    throw e
  } finally {await p.close()}
}
await runBrowser(false,async({page})=>{
  if (!process.argv.includes('--desktop')) await test(page,true)
  if (!process.argv.includes('--mobile')) await test(page,false)
})
