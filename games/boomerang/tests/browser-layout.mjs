import assert from 'node:assert/strict'
import { runBrowser } from './chromium.mjs'

const windows=[
  [320,568],[360,640],[360,740],[375,812],[390,844],[430,932],[540,720],[768,1024],
  [568,320],[640,360],[667,375],[740,360],[800,360],[844,390],[896,414],
  [640,480],[720,540],[820,610],[900,650],[901,540],[960,540],[1024,768],[1280,720],[1440,900],
]
const preview=[[360,740],[800,360],[1280,720]]
const details=process.argv.includes('--inspect-layout')
const failures=[]
let total=0
// 只量可見介面。可捲動的設定與大廳逐一捲到目標，場內不得靠捲動補救。
function measure(phase,selectors,modal) {
  const rect=e=>e.getBoundingClientRect()
  const portrait=document.body.classList.contains('portrait')
  const touch=document.body.classList.contains('touch')
  const top=portrait?47:0
  const right=touch && !portrait?55:0
  const bad=[]
  const parent=modal && document.querySelector(modal)
  if (parent && parent.scrollWidth>parent.clientWidth+2) bad.push(['橫向溢位',parent.clientWidth,parent.scrollWidth])
  if (phase==='候場' || phase==='結算') {
    const r=rect(document.getElementById('ready')), room=rect(parent)
    if (innerHeight>=360 && r.bottom>room.bottom+.1) bad.push(['準備未在首屏',r.bottom,room.bottom])
  }
  const active=[]
  for (const selector of selectors) {
    const element=document.querySelector(selector)
    if (!element) { bad.push([selector,'不存在']); continue }
    if (parent) element.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})
    const r=rect(element)
    const x=r.x+r.width/2,y=r.y+r.height/2
    const hit=document.elementFromPoint(x,y)
    const box=[r.x,r.y,r.width,r.height].map(Math.round)
    if (!element.contains(hit)) bad.push([selector,'點不到',hit?.id || hit?.tagName,...box])
    if (Math.min(r.width,r.height)<43.99) bad.push([selector,'觸控範圍',...box])
    if (r.x<-.1 || r.y<top-.1 || r.right>innerWidth-right+.1 || r.bottom>innerHeight+.1) {
      bad.push([selector,'超出可用範圍',...box])
    }
    if (!parent) {
      for (const [key,q] of active) {
        const a=Math.min(q.right,r.right)-Math.max(q.x,r.x), b=Math.min(q.bottom,r.bottom)-Math.max(q.y,r.y)
        if (a>1 && b>1) bad.push([key,selector,'重疊',Math.round(a),Math.round(b)])
      }
      active.push([selector,r])
    }
  }
  if (parent) parent.scrollTo(0,0)
  if (phase==='選角' || phase==='練習') {
    const title=rect(document.querySelector('#title')), island=rect(document.querySelector('#harbor'))
    if (title.right>island.x+1 && title.bottom>island.y+1 && title.top<island.bottom) bad.push(['標題與地圖交疊'])
    if (phase==='選角' && document.getElementById('go').textContent!=='開始對戰') bad.push(['混戰開始文字'])
    if (phase==='練習') {
      const route=rect(document.getElementById('route')), pace=rect(document.getElementById('pace'))
      if (route.right>pace.left || route.height>20 || route.bottom>island.bottom) bad.push(['練習提示溢出'])
      if (document.getElementById('go').textContent!=='開始練習') bad.push(['練習開始文字'])
    }
  }
  return bad
}
const buttons=['#menu','#guide','#previous','#island','#next','#online','#go','#difficulty','#gameType',
  ...['pip','bolt','ember'].map(s=>'[data-actor='+s+']')]
const entry=['#party','#netLevel','#password','#code','#create','#join','#exit']
const choices=['#netActor','#netMap','#syncMode','#original','#ready','#exit']
const panel=['#resume','#close','#start','#mode','#example','#screenCase','#slow','#step','#hitbox','#trails','#brake','#detail','#reset']
await runBrowser(false,async ({page,pass})=>{
  const p=await page('/?game=royale&level=easy&actor=ember&map=aurora-1',360,740)
  const inspect=async(phase,name,items,modal)=>{
    for (const [w,h] of windows) {
      await p.resize(w,h,w===390?2:1)
      await p.frames(5)
      const result=await p.evaluate('('+measure.toString()+')('+[phase,items,modal || ''].map(x=>JSON.stringify(x)).join(',')+')')
      total+=items.length
      if (result.length) failures.push({phase,w,h,result})
      if ((result.length && details) || preview.some(([x,y])=>x===w && y===h)) {
        await p.capture('layout-'+name+'-'+w+'-'+h,1)
      }
    }
  }
  try {
    await p.wait("document.querySelector('#arena.lit') && document.body.classList.contains('picking')",'四席選角')
    await inspect('選角','select',buttons)
    await p.click('menu')
    await p.wait("!document.querySelector('#panel').hidden",'開啟設定')
    await inspect('設定','panel',panel,'#panel')
    await p.click('close')
    await p.wait("document.body.classList.contains('picking')",'關閉設定')
    await p.click('online')
    await p.choose('party','4-1')
    await inspect('連線','entry',entry,'#lobby')
    await p.evaluate("document.getElementById('password').value="+JSON.stringify(pass)+";void 0")
    await p.click('create')
    await p.wait("!document.querySelector('#ready').hidden",'等候室準備')
    // 測試截圖以相同長度樣本文字取代短暫房號。
    const mask="(()=>{const el=document.getElementById('connection');el.textContent=el.textContent.replace(/[A-F0-9]{6}/,'ABC123')})()"
    await p.evaluate(mask)
    await inspect('候場','lobby',choices,'#lobby')
    await p.click('ready')
    await p.wait("document.body.classList.contains('fighting')",'進入混合房')
    await p.wait("document.querySelector('#lobby').open && !document.querySelector('#numbersPanel').hidden",'合成局結算',55000)
    await p.evaluate(mask)
    await inspect('結算','result',[...choices,'#numbersPanel summary'],'#lobby')
    await p.evaluate("document.querySelector('#numbersPanel').open=true")
    await inspect('診斷','result-detail',['#numbersPanel summary','#ready','#exit'],'#lobby')
    assert.equal(await p.evaluate("document.querySelector('#watch').hidden"),true)
    await p.click('exit')
    await p.wait("document.body.classList.contains('picking')",'離開連線回到選角')
    await p.choose('gameType','block')
    await p.wait("!document.querySelector('#pace').hidden",'選擇練習速度')
    await p.frames()
    await p.press('#pace')
    await inspect('練習','practice',[...buttons.filter(k=>!['#previous','#island','#next'].includes(k)),'#pace'])
    await p.press('#pace')
    await p.resize(800,360)
    await p.choose('gameType','throw')
    await p.frames(5)
    await p.press('#go')
    await p.wait("document.body.classList.contains('fighting')",'單機練習')
    await p.press('#throw')
    await p.wait("!document.querySelector('#watch').hidden",'單機回看入口')
    await inspect('單機結算','offline',['#pause','#watch','#go','#back'])
    await p.press('#watch')
    await p.frames(5)
    await p.press('#playback')
    await inspect('單機回看','review',['#scrub','#earlier','#playback','#later','#rate','#endReview'])
    console.log(windows.length+' 種視窗、'+total+' 次控制項檢查，異常組數',failures.length)
    if (failures.length) {
      const distinct=new Map()
      for (const {phase,w,h,result} of failures) for (const item of result) {
        const key=[phase,...item.slice(0,2)].join('/')
        if (!distinct.has(key)) distinct.set(key,[0,[w,h,...item]])
        distinct.get(key)[0]++
      }
      console.log(Object.fromEntries(distinct))
    }
    assert.equal(failures.length,0)
  } finally { await p.close() }
})
