import assert from 'node:assert/strict'
import { runBrowser } from './chromium.mjs'

const play = "document.body.classList.contains('reviewing') && document.getElementById('stage').textContent==='戰例'"
const pick = "document.body.classList.contains('picking') && !document.getElementById('go').hidden"
const time = "document.getElementById('scrub').valueAsNumber"
const flat = "document.getElementById('detail').value==='2d'"
const lit = "!!document.querySelector('#arena.lit #depth')"
const menu = "document.getElementById('panel')"
const note = "document.getElementById('caseNote').textContent"
const fileCount = "performance.getEntriesByType('resource').filter(r=>r.name.endsWith('.json')).length"

export async function openCase(p,map,group,touch=false,capture=false) {
  await p.wait(pick,'開啟前的選角')
  await p.choose('island',map)
  await p.frames()
  await p.press('#menu',touch)
  await p.wait('!'+menu+'.hidden','開啟戰例選擇')
  await p.choose('example',group)
  await p.evaluate("document.getElementById('examples').scrollIntoView({block:'center'})")
  await p.frames()
  if (capture) await p.capture('examples-panel')
  assert.equal(await p.evaluate("document.getElementById('gameCount').textContent"),'0 場')
  await p.press('#screenCase',touch)
  await p.wait(play+' || '+note+".includes('未能載入')",'載入內建合成戰例')
  assert.equal(await p.evaluate(play),true,await p.evaluate(note))
  assert.equal(await p.evaluate("document.querySelector('#hud .cyan b').textContent.startsWith('A ')"),true)
  assert.equal(await p.evaluate("document.getElementById('scrub').min"),'0')
  await p.frames(2)
}

export async function seek(p,tick) {
  await p.evaluate("(()=>{const bar=document.getElementById('scrub');bar.value="+tick+";bar.dispatchEvent(new Event('input'))})()")
  await p.frames()
  assert.equal(await p.evaluate(time),tick)
}

export async function closeCase(p,map,touch=false) {
  await p.press('#endReview',touch)
  await p.wait(pick,'回到原選角')
  assert.equal(await p.evaluate('document.body.dataset.map'),map)
  assert.equal(await p.evaluate("document.querySelector('#hud .cyan b').textContent"),'你')
  assert.equal(await p.evaluate("document.getElementById('watch').hidden"),true)
}

async function fullWipe(p,mobile,map) {
  await p.press('#menu',mobile)
  await p.wait('!'+menu+'.hidden','戰例設定')
  const binding = "document.querySelector('#bindings button').textContent"
  const previous = await p.evaluate(binding)
  if (!mobile) {
    await p.evaluate("document.getElementById('bindings').scrollIntoView({block:'center'})")
    await p.frames()
    await p.press('#bindings button')
    assert.match(await p.evaluate(binding),/請按鍵/)
  }
  await p.choose('example','wipe')
  await p.evaluate("document.getElementById('examples').scrollIntoView({block:'center'})")
  await p.frames()
  await p.press('#screenCase',mobile)
  await p.wait(play,'進入混戰全滅案例')
  await p.key('KeyD',true)
  await p.key('KeyD',false)
  await seek(p,204)
  await p.capture(mobile?'example-wipe-flat':'example-wipe')
  const state = await p.evaluate(`[document.querySelector('#hud .cyan b').textContent,
    document.querySelector('#hud .red b').textContent,document.getElementById('bState').textContent,
    document.getElementById('bFace').hidden,document.getElementById('bCd').style.width,
    document.getElementById('cue').textContent,document.querySelector('#bindings button').textContent]`)
  assert.deepEqual(state,['A 鉚釘','其餘三席','已淘汰',true,'0%','全員出局',previous])
  await seek(p,20)
  assert.equal(await p.evaluate("document.getElementById('bFace').hidden"),false)
  assert.notEqual(await p.evaluate("document.querySelector('#hud .red b').textContent"),'其餘三席')
  await closeCase(p,map,mobile)
}

async function compare(page,mobile) {
  const map='harbor-1'
  const p=await page('/.proxy/?actor=bolt&map='+map+(mobile?'&view=2d':''),mobile?360:1280,mobile?740:720)
  try {
    if (mobile) await p.enableTouch()
    await p.wait(pick+' && '+(mobile?flat:lit),'載入原選角')
    assert.equal(await p.evaluate(fileCount),0)
    await openCase(p,map,'4',mobile,mobile)
    const end=await p.evaluate("+document.getElementById('scrub').max")
    assert.equal(end,376)
    assert.equal(await p.evaluate(fileCount),1,'只下載本局')
    assert.equal(await p.evaluate("document.querySelector('#hud .cyan b').textContent"),'A 鉚釘')
    await seek(p,91)
    assert.match(await p.evaluate("document.querySelector('#cue').textContent"),/格擋成功/)
    await p.capture(mobile?'example-flat':'example-guard')
    await seek(p,end)
    assert.equal(await p.evaluate("document.querySelector('#cue').textContent"),'C 勝出')
    await seek(p,50)
    assert.equal(await p.evaluate("document.querySelector('#aState').textContent"),'持鏢')
    await p.press('#later',mobile)
    await p.frames()
    assert.equal(await p.evaluate(time),51)
    await closeCase(p,map,mobile)
    assert.equal(await p.evaluate("document.querySelector('#picks [aria-pressed=true]').dataset.actor"),'bolt')
    await fullWipe(p,mobile,map)
    await p.choose('gameType','throw')
    await p.frames()
    await p.press('#go',mobile)
    await p.wait("document.body.classList.contains('fighting')",'戰例後可實際開場')
    await p.frames(6)
    if (mobile) await p.press('#pause',true)
    else await p.press('#menu')
    await p.wait('!'+menu+'.hidden','開打後的面板')
    assert.equal(await p.evaluate("document.getElementById('examples').hidden"),true)
    assert.equal(await p.evaluate("document.getElementById('gameCount').textContent"),'0 場')
    console.log(mobile?'手機平面':'桌機立體','戰例載入、格擋、全局倒帶、席位、返回原選角及不計場次通過')
  } catch (error) {
    await p.capture('example-error')
    throw error
  } finally { await p.close() }
}

if (process.argv.includes('--examples')) await runBrowser(false,async ({page})=>{
  await compare(page,false)
  await compare(page,true)
})
