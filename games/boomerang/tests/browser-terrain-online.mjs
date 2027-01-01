import assert from 'node:assert/strict'
import { allTerrainIds, terrainVersion, terrainVersion2 } from '../index.ts'
import { dialog, fighting, lit, picking, settings } from './browser-terrain-tools.mjs'

// 僅在隔離的雙端試驗頁觀察有無試玩專屬欄位，保留公開地圖和狀態，不保存封包內容。
function observe(ids) {
  const socket = window.WebSocket
  const seen = window.netTrial = { connections:0, leaked:false }
  function check(raw) {
    if (ids.some(id=>raw.includes('"'+id+'"'))) seen.leaked=true
  }
  window.WebSocket = class Peer extends socket {
    constructor(...args) {
      super(...args)
      seen.connections++
      seen.cut = ()=>this.close()
      this.addEventListener('message',event=>{
        check(event.data)
        const data=JSON.parse(event.data)
        if (data.type!=='world') return
        seen.mode=data.mode
        seen.phase=data.phase
        seen.map=data.setup.mapId
        seen.count=data.connected.length
        if (seen.phase==='play') {
          seen.tick=data.world.tick
          if (seen.count===1) seen.offline=true
          if (seen.connections>1) seen.resumed=true
        }
      })
    }
    send(raw) { check(raw); return super.send(raw) }
  }
}
const source = '('+observe.toString()+')('+JSON.stringify([
  ...allTerrainIds,terrainVersion,terrainVersion2,'terrain','trial','series','turn','turnAt','M0','M1','S2','P2',
  'hitRule','harmless','impact',
])+')'

async function trial(p,mobile,extended) {
  const press = key=>p.press('#'+key,mobile)
  await p.send('Page.bringToFront')
  if (mobile) await p.enableTouch()
  await p.wait(picking+' && '+lit,'3D 選角')
  await press('terrainEntry')
  await p.wait(dialog,'戰術新圖')
  await p.choose('terrainSeats',mobile?'4':'2')
  const id=mobile?'altar-3':'sky-1'
  if (extended) {
    await p.press('[data-terrain="'+id+'"]',mobile)
    if (mobile) await press('hitReturn')
  }
  await press('terrainGo')
  await p.wait(fighting+' && document.body.classList.contains("terrain")','單機新圖')
  if (extended) {
    assert.equal(await p.evaluate('document.body.dataset.map'),id)
    assert.equal(await p.evaluate("document.getElementById('hitMark').textContent"),mobile?'B 返程':'')
  }
  await press(mobile?'pause':'menu')
  await p.wait(settings,'暫停')
  await press('terrainLeave')
  await p.wait(picking+' && !document.body.classList.contains("terrain")','回到原版')
  assert.ok(await p.evaluate("document.getElementById('hitMark').hidden"))
  assert.deepEqual(await p.evaluate('[netTrial.connections,document.body.dataset.map]'),[0,mobile?'aurora-1':'grove-1'])
}
async function enter(p,pass,code) {
  await p.send('Page.bringToFront')
  await p.press('#online',!!code)
  await p.wait("document.getElementById('lobby').open",'連線入口')
  await p.evaluate("document.getElementById('password').value="+JSON.stringify(pass)+";void 0")
  if (code) await p.evaluate("document.getElementById('code').value="+JSON.stringify(code)+";void 0")
  await p.press(code?'#join':'#create',!!code)
  await p.wait("netTrial.phase==='lobby' && !document.getElementById('ready').hidden",'雙端候場')
  if (!code) return p.evaluate("document.getElementById('connection').textContent.match(/[A-F0-9]{6}/)?.[0]")
}
export async function online(page,pass,extended=false) {
  const a=await page('/?map=grove-1&level=master',1280,720,source)
  const b=await page('/.proxy/?map=aurora-1&game=royale&level=normal&bots=flank',360,740,source)
  try {
    await trial(a,false,extended)
    await trial(b,true,extended)
    const code=await enter(a,pass)
    assert.ok(code?.length===6)
    await enter(b,pass,code)
    await a.wait("netTrial.map==='grove-1' && netTrial.count===2",'沿用舊圖')
    await a.choose('netMap','harbor-1')
    for (const p of [a,b]) await p.wait("netTrial.map==='harbor-1' && netTrial.mode==='D+'",'房主換圖')
    await a.click('ready')
    await b.press('#ready',true)
    await a.wait("netTrial.phase==='play' && netTrial.tick>8",'雙端開始')
    await b.wait("netTrial.phase==='play' && netTrial.tick>8",'手機開始')
    await b.evaluate('netTrial.cut()')
    await a.wait('netTrial.offline','中斷')
    await b.wait("netTrial.resumed && netTrial.count===2 && netTrial.tick>40",'原座重連')
    await a.wait('netTrial.count===2','房主持續遊戲')
    for (const p of [a,b]) {
      await p.send('Page.bringToFront')
      await p.wait("document.body.dataset.map==='harbor-1'",'雙端輪流切回前景繪出晴帆港')
      const result=await p.evaluate("[netTrial.leaked,netTrial.map,netTrial.mode,document.getElementById('duelStrip').hidden,document.body.dataset.map]")
      assert.deepEqual(result,[false,'harbor-1','D+',true,'harbor-1'])
    }
    console.log('單機新圖雙人、四人退出後，真 WS 雙端 D+ 舊圖、換圖、重連與試驗欄位隔離通過')
  } finally { await b.close(); await a.close() }
}
