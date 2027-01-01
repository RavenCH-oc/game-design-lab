import assert from 'node:assert/strict'
import { runBrowser } from './chromium.mjs'
import { getTerrain } from '../index.ts'
import { advance, clock, dialog, fighting, hud, lit, picking, settings } from './browser-terrain-tools.mjs'
import { dash, finish, observe, shot } from './browser-terrain-input.mjs'
import { online } from './browser-terrain-online.mjs'
import { read } from './browser-round.mjs'
import { capture, card, hitC, marks, menuLayout, skyDash } from './browser-return-tools.mjs'

async function seek(p,tick) {
  await p.evaluate("(()=>{const bar=document.getElementById('scrub');bar.value="+tick+";bar.dispatchEvent(new Event('input'))})()")
  await p.frames()
  assert.equal(await read(p,'moment'),'第 '+tick+' 刻')
}

// 雙橋合成戰例要能前後拖曳、辨認後段無傷，退回選單仍保留原種子與規則。
async function examples(p,press,width) {
  for (const [button,end,winner] of [['returnKick',289,'A'],['returnCounter',275,'B']]) {
    await press(button)
    await p.wait("document.getElementById('stage').textContent==='戰例'",'雙橋返程戰例')
    assert.equal(await read(p,'duelMark'),'雙橋港灣 · 混戰 · A 0.49 m · #420999')
    assert.equal(await read(p,'hitMark'),button==='returnKick'?'B・連殺':'B・反制')
    assert.ok(await p.evaluate("document.getElementById('hitMark').checkVisibility()"))
    assert.equal(await read(p,'moment'),'第 198 刻')
    assert.ok(await p.evaluate("document.getElementById('measure').hidden"))
    await hud(p)
    await seek(p,246)
    assert.equal(await read(p,'aState'),'回程')
    assert.match(await read(p,'cue'),/去程命中 C/)
    await seek(p,258)
    assert.match(await read(p,'cue'),/踢中/)
    await seek(p,266)
    assert.match(await read(p,'cue'),/回程命中 D/)
    assert.equal(await read(p,'aState'),'無傷回程')
    await hud(p)
    assert.ok(await p.evaluate("marks.harmless && marks.captions.includes('無傷')"),'回程命中後變成灰色虛線，鏢旁有無傷提示')
    if (button==='returnKick' && width===800) await capture(p,'harmless-800')
    await seek(p,265)
    assert.ok(await p.evaluate("!marks.harmless && !marks.captions.includes('無傷')"),'倒回後還原有傷狀態')
    if (button==='returnKick') {
      await seek(p,277)
      assert.equal(await read(p,'aState'),'持鏢')
      await seek(p,278)
      assert.equal(await read(p,'aState'),'蓄力中')
    }
    await seek(p,end)
    assert.equal(await read(p,'cue'),winner+' 勝出')
    await press('endReview')
    await p.wait(dialog,'戰例返回選圖')
    assert.equal(await p.evaluate("document.querySelector('#terrainHits [aria-pressed=true]').id"),'hitReturn')
    assert.match(await read(p,'terrainRules'),/#42$/)
  }
}

async function inspect(page,w,h) {
  const mobile=w<901, quality=mobile?'low':'high', other=mobile?'high':'low'
  const p=await page('/?level=normal',w,h,clock+observe+marks)
  const press=async id=>{ await p.press('#'+id,mobile); await p.frames() }
  const field=async id=>{ await p.press(card(id),mobile); await p.frames() }
  async function change() {
    await press(mobile?'pause':'menu')
    await p.wait(settings,'暫停')
    assert.equal(await read(p,'gameCount'),'0 場')
    await press('terrainChange')
    await p.wait(dialog,'換圖選單')
  }
  async function start(id,seats,detail,rule,seed=42) {
    await field(id)
    await p.choose('terrainSeats',String(seats))
    await p.choose('terrainDetail',detail)
    if (seats===4) await press(rule==='return'?'hitReturn':'hitDrop')
    assert.equal(await read(p,'terrainHint'),getTerrain(id).hint)
    assert.equal(await p.evaluate("document.getElementById('terrainHits').hidden"),seats===2)
    await press('terrainGo')
    await p.wait(fighting+' && document.body.dataset.map==="'+id+'"','開局')
    await p.wait((detail==='2d'?'!':'')+lit,'畫質')
    await advance(p,2)
    const label=await read(p,'duelMark')
    assert.ok(label.endsWith('#'+seed))
    assert.ok(label.includes(seats===2 ? 'S2 · '+(detail==='2d'?'2D P0':'P2')+' · B 0.58 m' : '混戰 · A 0.49 m'))
    assert.equal(await read(p,'hitMark'),seats===2?'':rule==='return'?'B 返程':'原版落鏢')
    assert.equal(await p.evaluate("document.getElementById('hitMark').checkVisibility()"),seats===4)
    assert.equal(await p.evaluate("document.body.classList.contains('squad')"),seats===4)
    await hud(p)
  }
  async function loseContext() {
    await p.evaluate("document.getElementById('depth').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()")
    await p.wait('!'+lit,'失去 WebGL 後回退 2D')
    await p.frames()
  }
  let stage='選單'
  try {
    if (mobile) await p.enableTouch()
    await p.wait(picking+' && '+lit,'3D 選角')
    await press('terrainEntry')
    await p.wait(dialog,'戰術新圖')
    await field('bridges-1')
    await press('tryReturn')
    assert.equal(await p.evaluate("document.getElementById('terrainSeats').value"),'4')
    await p.choose('terrainLevel','easy')
    await p.choose('terrainDetail',quality)
    if (w!==800) await capture(p,'menu-'+w)
    stage='四人合成戰例'
    await examples(p,press,w)
    for (const rule of ['drop','return']) {
      stage='雙橋四人 '+rule
      await start('bridges-1',4,quality,rule)
      await hitC(p,mobile)
      const phase=rule==='return'?'回程':'鏢落地'
      assert.equal(await read(p,'aState'),phase)
      if (mobile) assert.equal(await p.evaluate("document.querySelector('#melee span').textContent"),'踢擊')
      await advance(p,14)
      if (!mobile) await capture(p,'bridges-'+rule+'-1280')
      await advance(p,17)
      assert.equal(await read(p,'aState'),rule==='return'?'持鏢':'鏢落地')
      await finish(p,mobile)
      await press('watch')
      await p.wait("document.getElementById('stage').textContent==='回看'",'四人回看')
      await seek(p,62)
      assert.equal(await read(p,'aState'),phase)
      assert.equal(await read(p,'hitMark'),rule==='return'?'B 返程':'原版落鏢')
      await press('endReview')
      assert.equal(await read(p,'go'),'同種子再戰')
      await press('go')
      await advance(p,2)
      assert.equal(await read(p,'duelMark'),'雙橋港灣 · 混戰 · A 0.49 m · #42')
      if (rule==='return') await loseContext()
      await hitC(p,mobile)
      assert.equal(await read(p,'aState'),phase)
      await change()
      assert.equal(await p.evaluate("document.getElementById('terrainLevel').value"),'easy')
      assert.equal(await p.evaluate("document.querySelector('#terrainHits [aria-pressed=true]').id"),rule==='return'?'hitReturn':'hitDrop')
    }

    await p.choose('terrainLevel','normal')
    for (const id of ['sky-1','altar-3']) {
      stage=id+' 雙人原速折返'
      await start(id,2,quality)
      if (w!==800) await capture(p,id+'-'+w)
      await shot(p,id,mobile,true,w)
      if (id==='altar-3') await dash(p,id,mobile)
      await finish(p,mobile)
      await press('watch')
      await seek(p,24)
      assert.equal(await read(p,'aState'),'折返中')
      assert.equal(await read(p,'hitMark'),'')
      await press('endReview')
      await press('back')
      await p.wait(dialog,'戰果換圖')
    }

    for (const [run,detail] of [[27,other],[20,'2d'],[13,quality]]) {
      stage='浮空島助跑 '+run+' 刻'
      await start('sky-1',2,detail)
      if (run===13) {
        await loseContext()
        assert.match(await read(p,'duelMark'),/S2 · 2D P0/)
      }
      await skyDash(p,mobile,run,run===27)
      if (run===13) {
        await press('back')
        await p.wait(dialog,'早衝失足後換圖')
      } else await change()
    }

    let seed=42
    await p.choose('terrainSeed','next')
    await p.choose('terrainLevel','master')
    for (const id of ['sky-1','altar-3']) {
      stage=id+' 四人混戰切換'
      for (const rule of ['drop','return']) {
        await start(id,4,rule==='drop'?'2d':other,rule,++seed)
        if (mobile && rule==='return') {
          await p.resize(h,w,2)
          await p.frames(5)
          assert.equal(await read(p,'hitMark'),'B 返程')
          assert.ok(!await p.evaluate(fighting))
          await press('go')
          await advance(p,1)
          await p.resize(w,h,1)
          await p.frames(5)
          await press('go')
        }
        await advance(p,38)
        await change()
      }
    }
    stage='退出與還原'
    await p.choose('terrainSeed','same')
    await start('altar-3',2,quality,undefined,seed)
    assert.equal(await read(p,'masterMark'),'M0 原版')
    await change()
    await press('terrainExit')
    await p.wait(picking,'回到原版')
    assert.equal(await read(p,'hitMark'),'')
    assert.equal(await p.evaluate('document.body.dataset.map'),'harbor-1')
    await press('terrainEntry')
    await p.wait(dialog,'重新選圖')
    await p.choose('terrainSeats','4')
    assert.equal(await p.evaluate("document.querySelector('#terrainHits [aria-pressed=true]').id"),'hitDrop')
    assert.match(await read(p,'terrainRules'),/#42$/)
    console.log(w+'×'+h,'四人同種子命中對照、戰例、回看、再戰、雙人折返、浮空島三種落點、兩圖換種子、畫質及退出通過')
  } catch(error) {
    console.error(w,stage,await read(p,'aState'),await read(p,'duelMark'),await read(p,'hitMark'))
    throw error
  } finally { await p.close() }
}

await runBrowser(false,async({page,pass})=>{
  const only=process.argv.find(arg=>arg.startsWith('--width='))?.split('=')[1]
  if (process.argv.includes('--layout')) return menuLayout(page)
  if (process.argv.includes('--network')) return online(page,pass,true)
  for (const [w,h] of [[1280,720],[360,740],[800,360]]) if (!only || only===String(w)) await inspect(page,w,h)
  if (!only) {
    await menuLayout(page)
    await online(page,pass,true)
  }
})
