import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { mapIds, terrainIds } from '../index.ts'

export const shots = new URL('../trials/terrain/play/',import.meta.url)
export const lit = "!!document.querySelector('#arena.lit #depth')"
export const picking = "document.body.classList.contains('picking')"
export const fighting = "document.body.classList.contains('fighting')"
export const dialog = "document.querySelector('#terrainMenu').open"
export const settings = "!document.querySelector('#panel').hidden"

export async function capture(p,name) {
  if (!process.argv.includes('--write')) return
  await p.frames()
  await mkdir(shots,{recursive:true})
  const {data}=await p.send('Page.captureScreenshot',{format:'webp',quality:94})
  await writeFile(new URL(name+'.webp',shots),Buffer.from(data,'base64'))
}

// 固定每次推進的經過時間，保留頁面的實際鍵鼠、觸控、原策略 AI 與動畫。
function timing() {
  const frame = window.requestAnimationFrame.bind(window)
  let clock = 1000
  window.requestAnimationFrame = handler=>frame(()=>handler(clock))
  performance.now = ()=>clock
  window.advance = async ticks=>{
    while (ticks>0) {
      const n = Math.min(ticks,12)
      clock += n*1000/60 + 0.0001
      ticks -= n
      await new Promise(resolve=>requestAnimationFrame(resolve))
    }
  }
}
export const clock = '('+timing.toString()+')();'
export async function advance(p,ticks) {
  await p.evaluate('advance('+ticks+')')
  await p.frames(2)
}

function geometry(selectors) {
  const touch = document.body.classList.contains('touch')
  const portrait = document.body.classList.contains('portrait')
  const right = innerWidth - (touch && !portrait ? 55 : 0)
  const top = portrait ? 47 : 0, errors=[]
  const boxes = []
  for (const selector of selectors) {
    const item = document.querySelector(selector)
    if (!item) { errors.push('找不到 '+selector); continue }
    const r = item.getBoundingClientRect()
    const target = document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)
    const box = [selector,r.x,r.y,r.width,r.height].map(n=>typeof n==='number'?Math.round(n):n)
    if (!item.contains(target)) errors.push(['點不到',target?.id || target?.tagName,...box])
    if (r.top<top-.1 || r.left<-.1 || r.right>right+.1 || r.bottom>innerHeight+.1) errors.push(['出界',...box])
    if (Math.min(r.width,r.height)<43.99) errors.push(['觸控範圍不足',...box])
    if (item.scrollWidth>item.clientWidth+2) errors.push(['文字溢出',...box])
    for (const [id,b] of boxes) {
      if (Math.min(b.right,r.right)>Math.max(b.left,r.left)+.5 &&
          Math.min(b.bottom,r.bottom)>Math.max(b.top,r.top)+.5) errors.push(['重疊',id,selector])
    }
    boxes.push([selector,r])
  }
  const menu = document.getElementById('terrainMenu')
  if (menu.open && menu.scrollWidth>menu.clientWidth+2) errors.push(['對話框溢出',menu.scrollWidth-menu.clientWidth])
  return errors
}
export const measure = (p,selectors)=>p.evaluate('('+geometry.toString()+')('+JSON.stringify(selectors)+')')
// 測原字串與種子欄的最長情況。僅在同一個版面讀取動作中替換文字，不寫入遊戲狀態。
function readHud() {
  const label = document.getElementById('duelMark'), saved = label.textContent
  const errors=[]
  const inspect=()=>{
    const boxes=[]
    for (const key of ['#time','#stage','#duelStrip','.side.cyan','.side.red','#survivors','#pause','#stick']) {
      const item=document.querySelector(key), r=item.getBoundingClientRect()
      if (!r.width || !r.height) continue
      const box=[key,r.x,r.y,r.width,r.height]
      if (r.top<-.1 || r.left<-.1 || r.right>innerWidth+.1 || r.bottom>innerHeight+.1) errors.push(['出界',...box])
      if (item.scrollWidth>item.clientWidth+2) errors.push(['文字溢出',...box])
      for (const [id,b] of boxes) {
        if (Math.min(b.right,r.right)>Math.max(b.left,r.left)+.5 &&
            Math.min(b.bottom,r.bottom)>Math.max(b.top,r.top)+.5) errors.push(['遮擋',id,...box])
      }
      boxes.push([key,r])
    }
  }
  try {
    inspect()
    label.textContent=saved.replace(/#\d+$/,'#4294967295')
    inspect()
  } finally { label.textContent=saved }
  return errors
}
export const hud = async p=>assert.deepEqual(await p.evaluate('('+readHud.toString()+')()'),[])

export async function layout(page) {
  const p = await page('/?view=2d&map=castle-1',1280,720,clock)
  const sizes = [
    [320,568],[360,640],[360,740],[375,812],[390,844],[430,932],[540,720],[768,1024],
    [568,320],[640,360],[667,375],[740,360],[800,360],[844,390],[896,414],
    [640,480],[720,540],[820,610],[900,650],[901,540],[960,540],[1024,768],[1280,720],[1440,900],
  ]
  const entry = ['#terrainEntry','#guide','#menu','#previous','#island','#next','#gameType','#difficulty','#go','#online']
  const options = ['#terrainClose',...terrainIds.map(id=>'[data-terrain="'+id+'"]'),
    '#terrainSeats','#terrainLevel','#terrainSeed','#terrainDetail','#terrainExit','#terrainGo','#terrainDemo','#terrainControl']
  const failures = []
  try {
    await p.wait(picking,'選角')
    assert.equal(await p.evaluate('document.body.dataset.map'),'harbor-1')
    const optionsOf = id=>p.evaluate("[...document.getElementById('"+id+"').options].map(o=>o.value).sort()")
    for (const id of ['island','netMap']) assert.deepEqual(await optionsOf(id),[...mapIds].sort())
    for (const [w,h] of sizes) {
      await p.resize(w,h)
      await p.frames(4)
      const before = await measure(p,entry)
      if (before.length) failures.push([w,h,'選角',before])
      await p.press('#terrainEntry')
      await p.wait(dialog,'選圖')
      await p.choose('terrainLevel','master')
      await p.press('[data-terrain="altar-1"]')
      await p.frames()
      const after = await measure(p,options)
      if (after.length) failures.push([w,h,'新圖',after])
      if (w===320) await capture(p,'compact-'+w)
      await p.click('terrainClose')
      await p.frames()
    }
    for (const id of ['castle-1','outpost-1']) {
      if (id==='castle-1') await p.press('#terrainEntry')
      else {
        await p.press('#menu')
        await p.wait(settings,'暫停')
        await p.press('#terrainChange')
      }
      await p.wait(dialog,'選圖')
      await p.press('[data-terrain="'+id+'"]')
      await p.choose('terrainLevel','master')
      await p.press('#terrainGo')
      await p.wait(fighting,'開局')
      await advance(p,2)
      for (const [w,h] of sizes) {
        await p.resize(w,h)
        await p.frames(4)
        if (!await p.evaluate(fighting)) {
          await p.press('#go')
          await p.wait(fighting,'轉向後繼續')
        }
        const errors=await p.evaluate('('+readHud.toString()+')()')
        if (errors.length) failures.push([w,h,id,errors])
      }
    }
    console.log('新圖選單',sizes.length,'種視窗，原圖和房間清單隔離')
    assert.deepEqual(failures,[])
  } finally { await p.close() }
}
