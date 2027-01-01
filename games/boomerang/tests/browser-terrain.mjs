import assert from 'node:assert/strict'
import { runBrowser } from './chromium.mjs'
import { getTerrain, terrainIds } from '../index.ts'
import { online } from './browser-terrain-online.mjs'
import { capture, lit, clock, advance, picking, fighting, dialog, settings, layout, measure, hud } from './browser-terrain-tools.mjs'
import { observe, shot, dash, finish } from './browser-terrain-input.mjs'
import { read } from './browser-round.mjs'

async function examples(p,mobile,width) {
  const press = async id=>{ await p.press('#'+id,mobile); await p.frames() }
  const card = async id=>{ await p.press('[data-terrain="'+id+'"]',mobile); await p.frames() }
  const cases = [
    ['castle-1',205,243,253],['bridges-1',128,163,166],['altar-1',48,152,108],
  ]
  await card('outpost-1')
  assert.ok(await p.evaluate("document.getElementById('terrainSeats').value==='4' && document.getElementById('terrainSeats').options[0].disabled"))
  assert.ok(await p.evaluate("document.getElementById('terrainExamples').hidden"))
  for (const [id,at,win,loss] of cases) {
    await card(id)
    assert.equal(await p.evaluate("document.getElementById('terrainSeats').value"),'2')
    for (const [action,end,winner] of [['terrainDemo',win,'A'],['terrainControl',loss,'B']]) {
      await press(action)
      await p.wait("document.getElementById('stage').textContent==='戰例'",'開啟'+id+'技巧戰例')
      assert.equal(await read(p,'moment'),'第 '+at+' 刻')
      assert.equal(await read(p,'duelMark'),getTerrain(id).name+' · S2 · P2 · B 0.58 m · #8302100')
      await hud(p)
      if (id==='castle-1' && action==='terrainDemo') await capture(p,'example-'+width)
      assert.ok(await p.evaluate("document.getElementById('scrub').min==='0' && !document.getElementById('measure').hidden"))
      await advance(p,2*(end-at)+2)
      assert.equal(await read(p,'moment'),'第 '+end+' 刻')
      assert.equal(await read(p,'cue'),winner+' 勝出')
      await press('measure')
      await press('nearest')
      assert.ok(await read(p,'reading'))
      await press('endReview')
      await p.wait(dialog,'戰例返回選圖')
      assert.equal(await p.evaluate("document.querySelector('#terrainCards [aria-pressed=true]').dataset.terrain"),id)
      assert.ok((await read(p,'terrainRules')).endsWith('#42'))
    }
  }
  await p.choose('terrainDetail','2d')
  await press('terrainControl')
  await p.wait("document.getElementById('stage').textContent==='戰例'",'開啟平面對照戰例')
  assert.match(await read(p,'duelMark'),/S2 · 2D P0 · B 0.58 m · #8302100/)
  await hud(p)
  await press('endReview')
  await p.wait(dialog,'平面對照返回')
  // 同一輪事件中切換地圖，取消仍在讀取中的戰例。
  await p.evaluate("document.getElementById('terrainDemo').click();document.querySelector('[data-terrain=castle-1]').click()")
  await p.frames()
  assert.ok(await p.evaluate(dialog+" && document.getElementById('review').hidden"))
}

async function inspect(page,w,h) {
  const p=await page('/',w,h,clock+observe)
  const mobile=w<901
  const press=async id=>{ await p.press('#'+id,mobile); await p.frames() }
  const menu=async()=>{ await press(mobile?'pause':'menu'); await p.wait(settings,'暫停') }
  const change=async()=>{
    await menu()
    assert.ok(await p.evaluate("['wideChoice','duelLab','examples','opponentChoice','phoneSetup'].every(id=>document.getElementById(id).hidden)"))
    assert.equal(await read(p,'gameCount'),'0 場')
    await press('terrainChange')
    await p.wait(dialog,'改選新圖')
  }
  const choose=async(id,seats,level,quality,seed)=>{
    await p.press('[data-terrain="'+id+'"]',mobile)
    await p.choose('terrainSeats',String(seats))
    await p.choose('terrainLevel',level)
    await p.choose('terrainSeed',seed)
    await p.choose('terrainDetail',quality)
    assert.equal(await read(p,'terrainHint'),getTerrain(id).hint)
    await press('terrainGo')
    await p.wait(fighting+' && document.body.dataset.map==="'+id+'"','開局')
    await p.wait((quality==='2d'?'!':'')+lit,'畫質切換')
    await advance(p,2)
    await hud(p)
    assert.ok(await p.evaluate("document.getElementById('online').hidden"))
    assert.equal(await p.evaluate("document.body.classList.contains('squad')"),seats===4)
    assert.equal(await read(p,'masterMark'),seats===2 && level==='master'?'M0 原版':'')
  }
  const review=async(duel)=>{
    const mark=await read(p,'duelMark')
    assert.deepEqual(await measure(p,['#go','#watch','#back','#pause']),[])
    await press('watch')
    await p.wait("document.getElementById('stage').textContent==='回看'",'回看')
    await p.evaluate("(()=>{const bar=document.getElementById('scrub');bar.value=24;bar.dispatchEvent(new Event('input'))})()")
    await p.frames()
    assert.equal(await read(p,'duelMark'),mark)
    assert.equal(await p.evaluate("document.getElementById('measure').hidden"),!duel)
    if (duel) {
      assert.equal(await read(p,'aState'),'折返中')
      await press('measure')
      assert.match(await read(p,'reading'),/停留 · 無傷害/)
      await press('later')
      assert.equal(await read(p,'moment'),'第 25 刻')
    }
    await press('endReview')
    await p.wait("document.getElementById('stage').textContent==='終局'",'離開回看')
  }
  const mainQuality=mobile?'low':'high'
  let stage='入口'
  try {
    if (mobile) await p.enableTouch()
    await p.wait(picking+' && '+lit,'3D 選角')
    await p.frames(6)
    await capture(p,'home-'+w)
    await press('terrainEntry')
    await p.wait(dialog,'開啟新圖')
    await capture(p,'menu-'+w)
    if (mobile) {
      const rotation=()=>p.evaluate("document.querySelector('#terrainCards svg g').getAttribute('transform')")
      await p.resize(w===360?800:360,w===360?360:740,2)
      await p.frames(6)
      assert.equal(await rotation(),w===360?'rotate(0)':'rotate(-90)')
      await p.resize(w,h)
      await p.frames(6)
      assert.equal(await rotation(),w===360?'rotate(-90)':'rotate(0)')
    }
    stage='雙人戰例'
    await examples(p,mobile,w)
    const duels=terrainIds.filter(id=>getTerrain(id).seats.includes(2))
    for (const [i,id] of duels.entries()) {
      stage=id+' 雙人'
      if (i) await change()
      await choose(id,2,'normal',mainQuality,'same')
      assert.equal(await read(p,'duelMark'),getTerrain(id).name+' · S2 · P2 · B 0.58 m · #42')
      await shot(p,id,mobile,true,w,true)
      await dash(p,id,mobile)
      await finish(p,mobile)
      stage=id+' 雙人回看'
      if (!i) {
        await press('back')
        await p.wait(dialog,'戰果換圖')
        assert.ok(await p.evaluate("document.getElementById('terrainExamples').hidden"))
        await p.press('[data-terrain="outpost-1"]',mobile)
        await press('terrainClose')
        assert.equal(await read(p,'stage'),'終局')
        assert.ok((await read(p,'duelMark')).startsWith(getTerrain(id).name))
      }
      await review(true)
      assert.equal(await read(p,'go'),'同種子再戰')
      await press('go')
      await advance(p,2)
      assert.match(await read(p,'duelMark'),/#42$/)
    }
    stage='WebGL 降級與轉向'
    const last=duels.at(-1)
    await p.evaluate("document.getElementById('depth').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()")
    await p.wait("document.getElementById('duelMark').textContent.includes('2D P0')",'WebGL 回退')
    await shot(p,last,mobile,false,w)
    await dash(p,last,mobile,false)
    if (mobile) {
      await p.resize(w===360?800:360,w===360?360:740,2)
      await p.frames(6)
      assert.ok(await p.evaluate('!'+fighting))
      await press('go')
      await advance(p,2)
      assert.match(await read(p,'duelMark'),/S2 · 2D P0 · B 0.58 m · #42/)
      await p.resize(w,h,1)
      await p.frames(6)
      await press('go')
    }
    stage='原版大師與主動選擇平面'
    await change()
    await choose(duels[0],2,'master','2d','same')
    await shot(p,duels[0],mobile,false,w)
    await capture(p,'flat-'+w)
    await dash(p,duels[0],mobile,false)
    stage='切回另一種 3D 畫質'
    await change()
    await choose(duels[1],2,'hard',mobile?'high':'low','same')
    await shot(p,duels[1],mobile,true,w)
    await dash(p,duels[1],mobile)
    for (const ticks of [51,64]) {
      stage='雙橋港灣助跑 '+ticks+' 刻'
      await change()
      await choose('bridges-1',2,'normal',mainQuality,'same')
      await dash(p,'bridges-1',mobile,true,ticks)
    }
    let seed=42
    for (const id of terrainIds.filter(id=>getTerrain(id).seats.includes(4))) {
      stage=id+' 四人'
      await change()
      await choose(id,4,'easy',mobile?'high':'low','next')
      const tag=getTerrain(id).name+' · 混戰 · A 0.49 m · #'
      assert.equal(await read(p,'duelMark'),tag+(++seed))
      if (mobile) await press('throw')
      else {
        await p.mouse('mousePressed',850,330,'left')
        await p.mouse('mouseReleased',850,330,'left')
      }
      await advance(p,18)
      await capture(p,id+'-four-'+w)
      await advance(p,3)
      assert.notEqual(await read(p,'aState'),'可折返')
      if (mobile) await press('throw')
      else {
        await p.mouse('mousePressed',850,330,'left')
        await p.mouse('mouseReleased',850,330,'left')
      }
      await advance(p,1)
      assert.notEqual(await read(p,'aState'),'折返中')
      await finish(p,mobile)
      stage=id+' 四人回看'
      await review(false)
      assert.equal(await read(p,'go'),'換種子再戰')
      await press('go')
      await advance(p,2)
      assert.equal(await read(p,'duelMark'),tag+(++seed))
    }
    stage='改回同種子與退出'
    await change()
    await choose(duels[0],2,'hard',mainQuality,'same')
    assert.ok((await read(p,'duelMark')).endsWith('#'+seed))
    await change()
    await press('terrainExit')
    await p.wait(picking,'退出新圖')
    assert.equal(await p.evaluate('document.body.dataset.map'),'harbor-1')
    assert.equal(await read(p,'route'),'S0 基準 · P2')
    await p.choose('gameType','block')
    await p.frames()
    assert.equal(await p.evaluate('document.body.dataset.map'),'island-3')
    console.log(w+'×'+h,'地形開局、換圖、種子、投擲反解與鏢心、折返、衝刺、回看、轉向、畫質、退出通過')
  } catch(error) {
    console.error(w,stage,await read(p,'aState'),await read(p,'duelMark'))
    throw error
  } finally { await p.close() }
}

await runBrowser(false,async({page,pass})=>{
  const only=process.argv.find(arg=>arg.startsWith('--width='))?.split('=')[1]
  if (process.argv.includes('--network')) return online(page,pass)
  if (process.argv.includes('--layout')) return layout(page)
  for (const [w,h] of [[1280,720],[360,740],[800,360]]) if (!only || only===String(w)) await inspect(page,w,h)
  if (!only) {
    await layout(page)
    await online(page,pass)
  }
})
