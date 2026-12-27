// 以瀏覽器真實按鍵、滑鼠、觸控事件驅動試玩；僅固定幀時鐘。
import assert from 'node:assert/strict'
import { runBrowser } from './chromium.mjs'
import { source, start, waitSetup, read } from './browser-round.mjs'

const lit="!!document.querySelector('#arena.lit')"
const mark=p=>read(p,'duelMark')
const setup=p=>p.evaluate("['gameType','difficulty','island','radius','strategy','brake','sensitivity','meleeMode','dashMode'].map(id=>document.getElementById(id).value).concat(document.querySelector('#picks [aria-pressed=true]').dataset.actor)")
const check=(p,id)=>p.evaluate("document.getElementById('"+id+"').getAttribute('aria-pressed')")
const panel="!document.getElementById('panel').hidden"
async function inspect(page,mobile) {
  const w=mobile?360:1280
  const p=await page('/?map=aurora-1&level=master&actor=ember',w,mobile?740:720,source)
  const press=id=>p.press('#'+id,mobile)
  const menu=async()=>{await press('menu'); await p.wait(panel,'局前面板'); await p.frames()}
  const close=async()=>{await press('close');await waitSetup(p);await p.frames()}
  const state=()=>read(p,'aState')
  const reset=async()=>{await p.click('reset');await waitSetup(p);await p.frames()}
  const mouse=async(down)=>p.mouse(down?'mousePressed':'mouseReleased',960,332,'left')
  const push=async()=>{if(mobile) await press('throw');else {await mouse(true);await mouse(false)}}
  let stage='開始'
  try {
    if(mobile) await p.enableTouch()
    await waitSetup(p)
    await p.wait(lit,'3D')
    await p.frames()
    await p.capture('series-ready-'+w)
    assert.equal(await read(p,'route'),'S0 基準 · P2')
    await menu()
    assert.equal(await read(p,'seedLabel'),'種子 42')
    assert.equal(await check(p,'S0'),'true')
    await p.choose('seedMode','same')
    for(const id of ['S0','S2','S3','S1','S4']){
      stage=id+' 局前'
      await p.choose('mode',id==='S1'||id==='S3'?'hard':'master')
      await waitSetup(p)
      await menu()
      await press(id)
      await p.frames()
      assert.equal(await check(p,id),'true')
      assert.deepEqual(await setup(p),['duel',id==='S1'||id==='S3'?'hard':'master','aurora-1','B','original','C150','standard','press','drag','ember'])
      assert.ok(await p.evaluate("['radius','strategy','fixedDuel','preferences'].every(id=>document.getElementById(id).disabled)"))
      assert.equal(await read(p,'seedLabel'),'種子 42')
      assert.equal(await read(p,'gameCount'),'0 場')
      if(id==='S4') await p.capture('series-panel-'+w)
      await close()
      stage=id+' 試投'
      const advance=await start(p)
      await advance(2)
      const caption=id+' · P2 · B 0.58 m · #42'
      assert.equal(await mark(p),caption)
      // 首投按住滑鼠至開放折返，觸控點投只放手一次。
      if(mobile) await push()
      else await mouse(true)
      await advance(22)
      assert.equal(await state(),'去程')
      const manual=id==='S2'||id==='S4'
      if(mobile) assert.equal(await p.evaluate("document.getElementById('throw').disabled"),true)
      await advance(23)
      if(!mobile) await mouse(false)
      assert.equal(await state(),manual?'可折返':'去程')
      if(id==='S2') await p.capture('series-open-'+w)
      if(mobile) assert.equal(await p.evaluate("document.querySelector('#throw span').textContent"),manual?'折返':'飛行中')
      if(!mobile || manual) await push()
      await advance(24)
      assert.equal(await state(),manual?'折返中':'去程')
      if(manual) {
        await advance(26)
        assert.equal(await state(),'折返中')
        assert.match(await read(p,'tip'),/折返中/)
        if(mobile) assert.equal(await p.evaluate("document.querySelector('#throw span').textContent"),'折返中')
        await advance(27)
        assert.equal(await state(),'回程')
        if(id==='S2') await p.capture('series-back-'+w)
      } else {
        const out=id==='S1'?40:48
        await advance(11+out)
        assert.equal(await state(),'去程')
        await advance(12+out)
        assert.equal(await state(),'停留')
      }
      stage=id+' 結算與回看'
      // 往側邊走到場外結束測試，不直接改寫世界或結果。
      if(mobile) {
        const origin=await p.center('#stick')
        await p.touch('Start',origin)
        await p.touch('Move',{x:origin.x+58,y:origin.y})
      } else await p.key('KeyS',true)
      await advance(200)
      if(mobile) await p.touch('End')
      else await p.key('KeyS',false)
      await p.wait("!document.querySelector('#watch').hidden",'本局結算')
      assert.equal(await mark(p),caption)
      await press('watch')
      await p.wait("document.getElementById('stage').textContent==='回看'",'回看')
      await p.evaluate("(()=>{let r=document.getElementById('scrub');r.value=24;r.dispatchEvent(new Event('input'))})()")
      await p.frames()
      assert.equal(await mark(p),caption)
      assert.equal(await state(),manual?'折返中':'去程')
      await press('measure')
      await p.frames()
      if(manual) assert.match(await read(p,'reading'),/停留 · 無傷害/)
      if(id==='S2') await p.capture('series-review-'+w)
      await press('endReview')
      await p.frames()
      const repeat=await start(p)
      await repeat(2)
      assert.equal(await mark(p),caption)
      await press(mobile?'pause':'menu')
      await p.wait(panel,'暫停')
      assert.ok(await p.evaluate("document.getElementById('duelLab').hidden"))
      await reset()
      await menu()
      stage=id+' 保留檔位換對手'
      const other=id==='S1'||id==='S3'?'master':'hard'
      await p.choose('mode',other)
      await waitSetup(p)
      await p.frames()
      assert.equal((await setup(p))[1],other)
      assert.equal(await check(p,id),'true')
      const another=await start(p)
      await another(2)
      await push()
      await another(23)
      assert.equal(await mark(p),caption)
      assert.equal(await state(),manual?'可折返':'去程')
      if(manual) {
        await push()
        await another(24)
        assert.equal(await state(),'折返中')
      }
      await reset()
      await menu()
    }
    stage='換種子與復原'
    await p.choose('seedMode','normal')
    await p.frames()
    const first=Number((await read(p,'seedLabel')).split(' ')[1])
    await close()
    const advance=await start(p)
    await advance(4)
    assert.ok((await mark(p)).endsWith('#'+first))
    await reset()
    await menu()
    assert.equal(await read(p,'seedLabel'),'種子 '+(first+1))
    await press('S0')
    await p.frames()
    assert.equal(await read(p,'seedLabel'),'種子 '+(first+1))
    assert.deepEqual((await setup(p)).slice(3,5),['B','original'])
    await press('leaveSeries')
    await p.frames()
    assert.ok(await p.evaluate("!document.getElementById('radius').disabled && !document.getElementById('preferences').disabled"))
    await p.choose('brake','B90')
    await p.choose('strategy','commit')
    await press('enterSeries')
    await p.frames()
    assert.equal(await check(p,'S0'),'true')
    assert.equal((await setup(p))[5],'C150')
    await press('S4')
    await press('restoreDuel')
    await p.frames()
    assert.deepEqual((await setup(p)).slice(3,6),['A','original','B90'])
    assert.ok(await p.evaluate("document.getElementById('seriesPanel').hidden && document.getElementById('planeChoices').hidden"))
    await press('enterSeries')
    await press('S4')
    await p.frames()
    if(!mobile) {
      stage='重綁鍵盤'
      await p.evaluate("document.querySelector('#bindings button:nth-child(5)').scrollIntoView({block:'center'})")
      await p.frames()
      await p.press('#bindings button:nth-child(5)')
      await p.key('Space',true)
      await p.key('Space',false)
      await p.evaluate("document.getElementById('panel').scrollTop=0")
      await p.frames()
    }
    await close()
    const run=await start(p)
    await run(2)
    if(mobile) await push()
    else {
      await p.mouse('mouseMoved',960,332)
      await p.key('Space',true)
    }
    await run(22)
    if(!mobile) await p.key('Space',true)
    await run(23)
    assert.equal(await state(),'可折返')
    stage='中斷 WebGL'
    await p.evaluate("document.getElementById('depth').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()")
    await p.wait("document.getElementById('duelMark').textContent.includes('2D P0')",'2D 降級')
    assert.ok((await mark(p)).startsWith('S4 · 2D P0'))
    if(mobile) await push()
    else {
      await p.key('Space',false)
      await p.key('Space',true)
      await p.key('Space',false)
    }
    await run(24)
    assert.equal(await state(),'折返中')
    await p.capture('series-flat-'+w)
    if(mobile) {
      await p.resize(800,360,2)
      await p.frames(6)
      assert.ok((await mark(p)).startsWith('S4 · 2D P0'))
    }
    console.log(w,'五檔、同種子、換種子、實際折返、結算、再戰、回看、還原與降級通過')
  } catch(e) {
    console.error(w,stage,await mark(p),await state())
    await p.capture('series-error')
    throw e
  } finally {await p.close()}
}

await runBrowser(false,async({page})=>{
  if(!process.argv.includes('--desktop')) await inspect(page,true)
  if(!process.argv.includes('--mobile')) await inspect(page,false)
})
