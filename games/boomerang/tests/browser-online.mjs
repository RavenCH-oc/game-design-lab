// 隔離 Chrome。只觀察頁面收發的公開狀態與操作，不讀席位憑證、歷史或瀏覽器資料。
import assert from 'node:assert/strict'
import { runBrowser } from './chromium.mjs'

const probe = `{
  const Base = window.WebSocket
  const inspect=payload=>{
    if (['"trial"', '"radius"', '"tactics"', '"flight-1"', '"plane"', '"P0"', '"P1"', '"P2"', '"series"', '"series-1"', '"S0"', '"S1"', '"S2"', '"S3"', '"S4"', '"turn"', '"turnAt"', '"spent"', '"M0"', '"M1"', '"masterMode"', '"removed"', '"masterTrial"'].some(key=>payload.includes(key))) seen.localSetting=true
  }
  const seen = window.seen = { connections:0, actions:[], states:[], turns:0, cancels:0, changes:0 }
  window.addEventListener('resize',()=>{ if (seen.phase==='play') seen.changes++ })
  seen.taps=[]
  for (const name of ['pointerdown','pointerup','click','pointercancel']) window.addEventListener(name,e=>{
    if (seen.phase==='play') seen.taps.push(name+' '+e.target.id+' '+Math.round(e.clientX)+' '+Math.round(e.clientY))
  },true)
  window.WebSocket = class Socket extends Base {
    constructor(...args){
      super(...args)
      seen.connections++
      seen.cut = () => this.close()
      this.addEventListener('message',event=>{
        inspect(event.data)
        const data=JSON.parse(event.data)
        if (data.type==='seat') seen.seat=data.seat
        if (data.type!=='world') return
        if (data.phase==='play' && seen.phase!=='play') seen.turns++
        seen.phase=data.phase
        seen.mode=data.mode
        seen.tick=data.world.tick
        seen.result=data.world.result
        seen.map=data.world.mapId
        seen.setup=data.setup
        seen.cast=data.cast
        seen.ack=data.ack
        seen.connected=data.connected.length
        seen.graceMs=data.graceMs
        seen.remote=data.world.players[1]
        seen.forfeit=data.forfeit
        if (seen.connections>1 && !seen.firstBack) seen.firstBack={tick:seen.tick,events:data.events.length}
        if (data.phase==='play' && seen.connected<data.setup.humans) seen.disconnected=true
        seen.states.push(...data.events.map(e=>e.event.type))
      })
    }
    send(raw){
      inspect(raw)
      const data=JSON.parse(raw)
      if (data.type==='input') {
        if (data.input.cancel) seen.cancels++
        if (data.input.action) seen.actions.push(data.input.action)
        seen.lastInput=data.input
        seen.sent=data.seq
      }
      return super.send(raw)
    }
  }
}`
const lit = "document.querySelector('#arena.lit #depth')?.width>300"
const fighting = "document.body.classList.contains('fighting') && !document.querySelector('#lobby').open"
const end = "seen.phase==='end' && document.querySelector('#lobby').open"
async function enter(p,pass,room,party='2') {
  await p.send('Page.bringToFront')
  await p.wait(lit+' && document.body.classList.contains("picking")','選角頁')
  await p.press('#online')
  await p.wait("document.querySelector('#lobby').open",'開啟連線')
  if (!room) await p.choose('party',party)
  await p.evaluate("document.getElementById('password').value="+JSON.stringify(pass)+";void 0")
  if (room) await p.evaluate("document.getElementById('code').value="+JSON.stringify(room)+";void 0")
  await p.press(room ? '#join' : '#create')
  await p.wait("seen.phase==='lobby' && !document.querySelector('#ready').hidden",'等待入房')
  return p.evaluate("document.querySelector('#connection').textContent.match(/[A-F0-9]{6}/)?.[0]")
}

async function duel(page,pass) {
  const a = await page('/?actor=pip&map=grove-1',1190,720,probe)
  const b = await page('/.proxy/?actor=ember',360,740,probe)
  try {
    const seriesEntry = process.argv.includes('--series-entry')
    const masterEntry = process.argv.includes('--master-entry')
    const labEntry = masterEntry || seriesEntry || process.argv.includes('--lab-entry')
    const local = "[document.querySelector('#radius').value,document.querySelector('#strategy').value,document.querySelector('#fixedDuel').checked]"
    if (labEntry) {
      await a.send('Page.bringToFront')
      await a.wait(lit+' && document.body.classList.contains("picking")','單機選角頁')
      await a.choose('difficulty','master')
      await a.press('#menu')
      assert.deepEqual(await a.evaluate(local),['B','original',false])
      if (masterEntry) {
        await a.press('#S2')
        await a.press('#M1')
        await a.wait("document.getElementById('masterMark').textContent.startsWith('M1')",'桌機禁刀')
      } else {
        await a.press('#leaveSeries')
        await a.choose('radius','C')
        await a.choose('strategy','commit')
        assert.deepEqual(await a.evaluate(local),['C','commit',false])
      }
      await a.press('#close')
    }
    if (labEntry) {
      // 保留桌機從 C 加候選策略入房，另一端從 P2 進入同一房間。
      await b.send('Page.bringToFront')
      await b.wait(lit+' && document.body.classList.contains("picking")','手機單機選角頁')
      if (masterEntry) await b.choose('difficulty','master')
      await b.press('#menu',masterEntry)
      if (masterEntry) {
        await b.press('#S2',true)
        await b.press('#M1',true)
        await b.wait("document.getElementById('masterMark').textContent.startsWith('M1')",'觸控禁刀')
      } else if (seriesEntry) await b.press('#S4')
      else {
        await b.press('#leaveSeries')
        await b.press('#enterPlane')
        await b.press('#P2')
      }
      await b.press('#close')
      const marker=masterEntry?'S2 折返 · P2':seriesEntry?'S4 組合 · P2':'P2 · B'
      await b.wait("document.getElementById('route').textContent.includes('"+marker+"')",'手機胸口高度')
      await a.send('Page.bringToFront')
    }
    const code = await enter(a,pass)
    if (labEntry) assert.deepEqual(await a.evaluate(local),['A','original',false])
    assert.ok(code && code.length===6)
    await a.press('#ready')
    await a.wait("document.getElementById('ready').disabled",'房主先確認')
    await b.enableTouch()
    await enter(b,pass,code)
    await a.wait("seen.connected===2 && seen.cast.B==='ember'",'雙端辨識造型')
    assert.equal(await a.evaluate("document.getElementById('ready').disabled"),false)
    assert.equal(await a.evaluate("document.getElementById('connection').textContent.includes('設定已改，請再準備')"),true)
    assert.equal(await b.evaluate("document.getElementById('connection').textContent.includes('請再準備')"),false)
    assert.deepEqual(await b.evaluate("[seen.seat,seen.map,seen.mode,document.querySelector('#netActor').value,document.querySelector('#netMap').disabled]"),
      ['B','grove-1','D+','ember',true])
    await b.choose('netActor','bolt')
    await a.wait("seen.cast.B==='bolt'",'換角送達')
    await a.choose('netMap','harbor-1')
    await b.wait("seen.map==='harbor-1'",'換圖送達')
    await a.click('ready')
    await b.press('#ready',true)
    await b.wait(fighting,'手機對戰開始')
    await b.frames(5)
    for (const selector of ['#meter','#leave']) {
      const r=await b.center(selector)
      assert.ok(r.active && r.w>=44 && r.h>=44 && r.y-r.h/2>=47 && r.y+r.h/2<=95,
        selector+' 超出操作帶 '+JSON.stringify(r))
    }
    if (labEntry) for (const client of [a,b]) {
      assert.deepEqual(await client.evaluate(local),['A','original',false])
      assert.ok(await client.evaluate("document.getElementById('duelMark').hidden && document.getElementById('planeChoices').hidden && document.getElementById('seriesPanel').hidden && document.getElementById('masterTrial').hidden && document.getElementById('masterMark').hidden"))
    }
    await b.capture('online-360')
    await b.press('#meter',true)
    await b.wait("!document.querySelector('#metrics').hidden",'即時 HUD')
    await b.wait("document.querySelector('#metrics').textContent.includes('TPS')",'等待即時取樣')
    await b.capture('online-meters')
    assert.equal(await b.evaluate("document.querySelector('#metrics').getBoundingClientRect().bottom<=124"),true)
    await b.press('#meter',true)
    await b.wait("document.querySelector('#metrics').hidden",'收起直式即時 HUD')
    assert.equal(await b.evaluate("document.querySelector('#aFace').src.includes('bolt-')"),true)
    const dash = await b.center('#dash')
    await b.touch('Start',dash)
    await b.touch('Move',{x:dash.x,y:dash.y-64})
    await b.touch('End')
    await a.wait("seen.states.includes('land')",'B 席直式拖放衝刺')
    assert.ok(await b.evaluate("seen.actions.find(x=>x.kind==='dash').dir.x < -.99"))
    await b.resize(800,360,2)
    await b.frames()
    await b.capture('online-800')
    if (process.argv.includes('--stable')) await b.wait('seen.tick>'+((await b.evaluate('seen.tick'))+36),'轉向後固定 600ms')
    await b.press('#meter',true)
    await b.wait("!document.querySelector('#metrics').hidden && document.querySelector('#metrics').textContent.includes('TPS')",'橫式即時 HUD')
    await b.capture('online-landscape-meters')
    assert.equal(await b.evaluate("document.querySelector('#metrics').getBoundingClientRect().left>=document.querySelector('#field').getBoundingClientRect().right-1"),true)
    await b.press('#meter',true)
    await b.wait("document.querySelector('#metrics').hidden",'收起橫式即時 HUD')
    const meter = await b.center('#meter')
    await b.touch('Start',meter)
    await b.touch('Move',{x:meter.x,y:meter.y+68})
    await b.touch('End')
    await b.frames(5)
    assert.equal(await b.evaluate("document.querySelector('#metrics').hidden"),true)
    await b.wait("!document.querySelector('#skills.aiming') && !document.querySelector('#stick.pressed')",'即時場內轉向')
    await b.press('#melee',true)
    await b.wait("seen.actions.some(x=>x.kind==='slash')",'近戰按下')
    const tick = await b.evaluate('seen.tick')
    await b.evaluate("seen.cut()")
    await a.wait("seen.connected===1",'對手斷線不暫停')
    await b.wait("seen.connections===2 && seen.connected===2 && seen.tick>"+tick+" && "+fighting,'回到場上')
    assert.deepEqual(await b.evaluate("[seen.seat,seen.cast.B,seen.map,seen.mode]"),['B','bolt','harbor-1','D+'])
    await b.wait(lit,'重連後的實體場景')
    await a.send('Page.bringToFront')
    await a.wait(fighting,'桌機對戰繼續')
    await a.frames(5)
    await a.press('#meter')
    await a.wait("!document.querySelector('#metrics').hidden && document.querySelector('#metrics').textContent.includes('模式 D+')",'首局桌機展開 D+ 資訊')
    assert.equal(await a.evaluate("document.querySelector('#bFace').src.includes('bolt-')"),true)
    await a.mouse('mouseMoved',980,350)
    await a.mouse('mousePressed',980,350,'left')
    await a.mouse('mouseReleased',980,350,'left')
    await b.wait("seen.states.includes('wall')",'桌機投擲撞柱')
    await a.wait("document.querySelector('#aState').textContent==='鏢落地'",'自己顯示落鏢')
    await a.capture('online-dplus-wall')
    await a.mouse('mousePressed',980,350,'left')
    await a.mouse('mouseReleased',980,350,'left')
    await b.wait("seen.states.includes('recalled')",'遠端看見召回')
    await a.key('KeyA',true)
    await a.wait(end,'首局完成')
    await a.key('KeyA',false)
    await b.wait(end,'兩端皆顯示終局')
    assert.deepEqual(await a.evaluate("seen.actions.map(a=>a.kind)"),['throw','recall'])
    const first=await a.evaluate("document.getElementById('report').textContent")
    for (const item of ['送出 投擲','畫面 投擲','蓄力','出手','撞柱','送出 召回','畫面 召回','收回鏢','跌落']) assert.ok(first.includes(item),item)
    assert.doesNotMatch(first,/送出 衝刺|送出 揮砍/)
    const second=await b.evaluate("document.getElementById('report').textContent")
    assert.match(second,/送出 衝刺/)
    assert.match(second,/收到 第 \d+ 刻 落地/)
    assert.match(second,/紀錄可能不全/)
    assert.doesNotMatch(second,/送出 投擲/)
    for (const p of [b,a]) {
      await p.send('Page.bringToFront')
      await p.frames(6)
      await p.evaluate(`(()=>{
        const node=document.getElementById('connection')
        node.style.visibility='hidden'
        document.getElementById('numbersPanel').open=true
        document.querySelector('#numbersPanel summary').scrollIntoView({block:'start'})
      })()`)
      await p.capture(p===a?'online-history':'online-history-phone')
      if (p===b) {
        await p.resize(360,740,1)
        await p.frames(8)
        await p.evaluate("document.querySelector('#numbersPanel summary').scrollIntoView({block:'start'})")
        await p.capture('online-history-portrait')
        await p.resize(800,360,2)
        await p.frames(6)
      }
      await p.evaluate("document.getElementById('connection').style.visibility='';document.getElementById('numbersPanel').open=false;document.getElementById('lobby').scrollTop=0")
    }
    await a.press('#ready')
    await b.wait("document.querySelector('#guests').textContent.includes('已準備')",'房主同意再戰')
    await a.evaluate('seen.cut()')
    await a.wait("document.querySelector('#guests').hidden && document.querySelector('#connection').textContent.includes('嘗試回到原席')",'重試時隱藏上一份確認')
    await b.wait("document.querySelector('#connection').textContent.includes('等待原席重連')",'已結算房間不可補席')
    await a.wait("seen.connections===2 && seen.connected===2 && !document.querySelector('#ready').hidden && !document.querySelector('#ready').disabled",'重接後可再次確認')
    await b.wait("seen.connected===2 && !document.querySelector('#guests').textContent.includes('已準備')",'雙方確認清除')
    await b.click('ready')
    await a.wait("document.querySelector('#guests').textContent.includes('已準備')",'對手同意再戰')
    await a.choose('syncMode','B')
    await b.wait("seen.mode==='B' && !document.querySelector('#ready').disabled",'清除舊版準備')
    await a.choose('netMap','kiln-1')
    await b.wait("seen.setup.mapId==='kiln-1'",'次局改圖')
    assert.equal(await b.evaluate('seen.map'),'harbor-1')
    assert.equal(await b.evaluate("document.getElementById('connection').textContent.includes('設定已改，請再準備')"),true)
    await b.send('Page.bringToFront')
    await b.frames(4)
    await b.press('#ready',true)
    await a.send('Page.bringToFront')
    await a.frames(3)
    await a.press('#ready')
    await a.wait(fighting+" && seen.turns===2 && seen.map==='kiln-1'",'B 重賽換圖')
    assert.equal(await a.evaluate("document.getElementById('report').textContent"),'')
    assert.equal(await a.evaluate("document.getElementById('metrics').textContent"),'取樣中…','不可沿用前局 D+ 及候場資料')
    await a.wait("document.querySelector('#metrics').textContent.includes('模式 B ·')",'新一局的 B 統計')
    await a.wait(lit,'次局場景')
    await a.frames(4)
    await a.key('KeyQ',true)
    await a.mouse('mouseMoved',42,350)
    await a.key('KeyQ',false)
    await b.wait(end+" && seen.turns===2",'B 終局')
    assert.equal(await b.evaluate("document.querySelector('#connection').textContent.includes('勝利')"),true)
    assert.equal(await b.evaluate("document.getElementById('connection').textContent.includes('請再準備')"),false)
    assert.equal(await a.evaluate("document.querySelector('#connection').textContent.includes('落敗')"),true)
    const summary = await b.evaluate("document.querySelector('#report').textContent")
    assert.ok(summary.length>0)
    assert.doesNotMatch(summary,/送出 衝刺|送出 揮砍/)
    const last=await a.evaluate("document.getElementById('report').textContent")
    assert.match(last,/送出 衝刺/)
    assert.match(last,/收到 第 \d+ 刻 衝刺/)
    assert.doesNotMatch(last,/送出 投擲|收回鏢/)
    for (const p of [a,b]) {
      if (p===b) {
        await b.wait("document.querySelector('#connection').textContent.includes('房間已關閉')",'正常局後清房通知')
        assert.equal(await b.evaluate('seen.connections'),2)
        assert.equal(await b.evaluate("!document.querySelector('#entry').hidden"),true)
        assert.equal(await b.evaluate("document.querySelector('#connection').textContent.includes('上局勝利')"),true)
        assert.equal(await b.evaluate("document.querySelector('#report').textContent"),summary)
        assert.equal(await b.evaluate("document.querySelector('#numbersPanel').hidden"),false)
        assert.equal(await b.evaluate("document.querySelector('#code').value"),'')
        await b.send('Page.bringToFront')
        await b.capture('online-ended')
      }
      await p.click('exit')
      await p.send('Page.bringToFront')
      await p.wait("document.body.classList.contains('picking')",'返回單機')
      assert.equal(await p.evaluate("document.querySelector('#password').value.length"),0)
    }
    if (labEntry) {
      for (const client of [a,b]) assert.equal(await client.evaluate('!!seen.localSetting'),false)
      if (masterEntry) {
        for (const client of [a,b]) {
          await client.send('Page.bringToFront')
          await client.press('#menu')
          await client.press('#S2')
          await client.wait("document.getElementById('masterMark').textContent==='M0 原版'",'離房重設')
        }
        console.log('雙端從禁刀入房，近戰正常、無試驗欄位，離房後回到 M0')
      } else console.log('單機 C 與候選策略、'+(seriesEntry?'S4 P2':'高度比較 P2')+' 入房後清除，雙端 WS 無本機參數')
    }
    console.log('Chrome 桌機＋手機 D+ 與 B、代理路徑、換角換圖、斷線歸席、轉向、衝刺、近戰、投召、重賽與勝負一致')
  } catch (error) {
    for (const p of [a,b]) console.error(await p.evaluate("[document.body.className,document.hidden,seen.seat,seen.phase,seen.tick,seen.mode,seen.connections,seen.actions,seen.states.slice(-6),seen.taps.slice(-12),document.querySelector('#metrics').hidden]"))
    throw error
  } finally { await b.close(); await a.close() }
}

async function squad(page,pass) {
  // 四個各自有 WebGL、UI 和 WS 的同源 iframe，讓所有渲染迴圈一起前進。
  const p = await page('/assets/THREE-LICENSE.txt',1600,800,probe)
  const each = fn => Promise.all([0,1,2,3].map(i=>fn(i)))
  const at = (i,expr) => p.evaluate('frames['+i+'].eval('+JSON.stringify(expr)+')')
  const all = expr => p.wait('[...document.querySelectorAll("iframe")].every(e=>e.contentWindow.eval('+JSON.stringify(expr)+'))','四個嵌入畫面 '+expr.slice(0,56))
  const press = (i,id) => at(i,"document.getElementById('"+id+"').click()")
  try {
    await p.evaluate(`document.body.innerHTML='';document.body.style='margin:0;display:grid;grid-template-columns:800px 800px'
      for (const actor of ['pip','bolt','ember','bolt']) {
        const f=document.createElement('iframe')
        f.style='width:800px;height:400px;border:none'
        f.src='/.proxy/?game=royale&map=aurora-1&actor='+actor
        document.body.append(f)
      }`)
    await p.wait("[...document.querySelectorAll('iframe')].filter(e=>e.contentDocument.querySelector('#arena.lit')).length===4",'四端載入')
    await all("document.body.classList.contains('picking') && seen.connections===0")
    async function openFour() {
      await each(i=>press(i,'online'))
      await each(i=>at(i,"document.getElementById('password').value="+JSON.stringify(pass)+";void 0"))
      await press(0,'create')
      await p.wait("frames[0].seen.phase==='lobby'",'四人開房')
      const code=await at(0,"document.querySelector('#connection').textContent.match(/[A-F0-9]{6}/)[0]")
      for (let i=1;i<4;i++) {
        await at(i,"document.querySelector('#code').value="+JSON.stringify(code)+";void 0")
        await press(i,'join')
        await p.wait("frames["+i+"].seen.phase==='lobby'",'混戰加入')
      }
      await all("seen.connected===4 && seen.setup.humans===4 && seen.map==='aurora-1'")
      assert.deepEqual(await each(i=>at(i,'seen.seat')),['A','B','C','D'])
      await each(i=>press(i,'ready'))
      await all(fighting+' && seen.tick>8')
    }
    await openFour()
    await p.frames(4)
    assert.ok(await at(0,"document.querySelector('#survivors').textContent.includes('B 鉚釘') && document.querySelector('#survivors').textContent.includes('D 鉚釘')"))
    assert.ok(await at(1,"document.querySelector('#survivors').textContent.includes('D 鉚釘')"))
    assert.ok(await at(3,"document.querySelector('#survivors').textContent.includes('B 鉚釘')"))
    await p.capture('online-four',1)
    await each(i=>at(i,`window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyD'}))`))
    await all("seen.lastInput?.move && Math.abs(seen.lastInput.move.x)>.9")
    await each(i=>at(i,`window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyD'}))`))
    await all("seen.lastInput?.move?.x===0")
    await at(2,'seen.cut()')
    await p.wait("[0,1,3].every(i=>frames[i].seen.disconnected)",'另外三端都收到斷線狀態')
    await p.wait("frames[2].seen.connections===2",'原 C 席重新連線')
    await all("seen.connected===4 && seen.tick>30 && !document.querySelector('#lobby').open")
    assert.equal(await at(2,'seen.seat'),'C')
    await press(1,'leave')
    await p.wait("frames[0].seen.connected===3 && frames[0].seen.states.includes('death')",'B 離席其餘三人繼續')
    await p.wait("frames[1].document.body.classList.contains('picking')",'B 回到單機')
    await at(3,"window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyA'}))")
    await p.wait("!frames[3].document.querySelector('#notice').hidden",'D 出局跟看')
    const ack = await at(3,'seen.sent')
    await at(3,"window.dispatchEvent(new KeyboardEvent('keydown',{code:'ShiftLeft'}))")
    await p.frames(6)
    assert.equal(await at(3,'seen.sent'),ack)
    // D 看著 A 揮砍，兩端局後紀錄都應只含本人，換席不能把 A 的動作記到 D。
    await at(0,"window.dispatchEvent(new KeyboardEvent('keydown',{code:'Mouse2'}))")
    await at(0,"window.dispatchEvent(new KeyboardEvent('keyup',{code:'Mouse2'}))")
    await p.wait("frames[3].seen.states.includes('action')",'D 跟看收到其他席位出招')
    await press(2,'leave')
    await p.wait("frames[0].seen.phase==='end' && frames[3].seen.phase==='end'",'A 勝出')
    assert.equal(await at(0,"document.querySelector('#ready').hidden && document.querySelector('#connection').textContent.includes('勝利')"),true)
    const history="document.querySelector('#report .exchange')?.textContent"
    const survivor=await at(0,history),fallen=await at(3,history)
    assert.match(survivor,/送出 揮砍/)
    assert.match(survivor,/收到 第 \d+ 刻 揮砍/)
    assert.doesNotMatch(survivor,/離席|跌落/)
    assert.match(fallen,/收到 第 \d+ 刻 跌落/)
    assert.doesNotMatch(fallen,/送出|揮砍|衝刺|離席/)
    await press(0,'exit')
    await press(3,'exit')
    await all("document.body.classList.contains('picking')")
    await press(0,'online')
    await at(0,"document.querySelector('#password').value="+JSON.stringify(pass)+";document.querySelector('#party').value='4-1';document.querySelector('#party').dispatchEvent(new Event('change'))")
    assert.equal(await at(0,"!document.querySelector('#netLevelRow').hidden && document.querySelector('#netLevel').value==='easy'"),true)
    await at(0,"document.querySelector('#netLevel').value='hard'")
    await press(0,'create')
    await p.wait("frames[0].seen.setup.humans===1 && frames[0].seen.setup.level==='hard'",'混合房')
    assert.equal(await at(0,"document.querySelectorAll('#guests span').length"),4)
    await press(0,'ready')
    await p.wait("frames[0].seen.phase==='play' && frames[0].seen.tick>40 && frames[0].seen.setup.seats===4",'混合房三個 AI 運作')
    await press(0,'leave')
    await all("document.body.classList.contains('picking')")
    console.log('Chrome 四個 iframe 同場真 WS、四席輸入、重連、離場淘汰、出局跟看與一人三 AI 通過')

    // B 由經典入口加入。B 眼中的 D 是黃色近鄰，A 與 B 的重複造型要標出原席。
    await at(1,"location.replace('/.proxy/?classic=1')")
    await p.wait("frames[1].document.body?.classList.contains('classic') && frames[1].seen?.connections===0",'經典版加入')
    await openFour()
    await p.frames(8)
    const red = "document.querySelector('#hud .red')"
    assert.deepEqual(await at(1,"["+red+".querySelector('b').textContent,getComputedStyle("+red+").color]"),['鉚釘','rgb(255, 195, 70)'])
    assert.equal(await at(1,"document.querySelector('#depth')===null"),true)
    assert.ok(await at(1,"document.getElementById('leave').getBoundingClientRect().right<=innerWidth-55"))
    await p.capture('online-classic',1)
    await at(3,"window.dispatchEvent(new KeyboardEvent('keydown',{code:'Mouse0'}))")
    await at(3,"window.dispatchEvent(new KeyboardEvent('keyup',{code:'Mouse0'}))")
    await p.wait("/蓄力|去程/.test(frames[1].document.querySelector('#bState').textContent)",'經典版看到同一目標出手')
    await press(1,'leave')
    await p.wait("!frames[1].document.body.classList.contains('linked') && !frames[1].document.body.classList.contains('squad')",'經典回到雙人狀態')
    assert.equal(await at(1,red+".querySelector('b').textContent"),'陪練')
    assert.equal(await at(1,"getComputedStyle("+red+").color"),'rgb(255, 121, 110)')
    for (const i of [0,2,3]) await press(i,'leave')
    console.log('經典 2D 客戶端加入四人房、目標狀態與色彩、離房還原雙人 HUD 通過')
  } catch (error) {
    console.error(await each(i=>at(i,"[document.body.className,seen.seat,seen.phase,seen.tick,seen.connections,seen.states.slice(-6)]").catch(()=>null)))
    throw error
  } finally { await p.close() }
}
// 在同一個連線對話中換房。前一場四席，房主解散後由經典入口改開雙人房。
async function changeRoom(page,pass) {
  const a=await page('/?actor=bolt&map=harbor-1',1180,720,probe)
  const b=await page('/.proxy/?classic=1',1160,720,probe)
  try {
    const code=await enter(a,pass,undefined,'4-2')
    await b.send('Page.bringToFront')
    await b.press('#online')
    const auth="document.getElementById('password').value="+JSON.stringify(pass)+";void 0"
    await b.evaluate(auth)
    await b.evaluate("document.getElementById('code').value="+JSON.stringify(code)+";void 0")
    await b.press('#join')
    await b.wait("document.body.classList.contains('squad') && seen.connected===2 && seen.seat==='B'",'經典入口加入混合房')
    assert.equal(await b.evaluate('document.body.dataset.map'),'harbor-1')
    await a.click('exit')
    await b.wait("!document.querySelector('#entry').hidden && document.querySelector('#connection').textContent.includes('房間已關閉')",'原房主離開')
    await b.evaluate(auth)
    await b.press('#create')
    await b.wait("seen.phase==='lobby' && seen.seat==='A' && seen.setup.seats===2",'原分頁內另建雙人房')
    const next=await b.evaluate("document.querySelector('#connection').textContent.match(/[A-F0-9]{6}/)[0]")
    await enter(a,pass,next)
    await b.wait("seen.connected===2 && seen.cast.B==='bolt'",'原房主加入新房')
    await a.press('#ready')
    await b.send('Page.bringToFront')
    await b.press('#ready')
    await b.wait(fighting+" && seen.tick>10",'重新開場')
    const status="[document.querySelector('#hud .red b').textContent,document.body.dataset.map,document.getElementById('board').getAttribute('aria-label'),document.getElementById('survivors').hidden]"
    assert.deepEqual(await b.evaluate(status),['對手','island-3','浮島練習場，青色是你，紅色是對手',true])
    await b.press('#leave')
    await b.wait("!document.body.classList.contains('linked')",'離場還原')
    await b.frames(5)
    assert.equal((await b.evaluate(status))[0],'陪練')
    console.log('經典版由四席客人改開雙人房，原視窗內切換對手、地圖和身份通過')
  } finally { await b.close(); await a.close() }
}
async function resizing(page,pass) {
  const p=await page('/assets/THREE-LICENSE.txt',2080,940,probe)
  const at=(i,expr)=>p.evaluate('frames['+i+'].eval('+JSON.stringify(expr)+')')
  const click=(i,id)=>at(i,"document.getElementById('"+id+"').click()")
  try {
    await p.evaluate(`document.body.innerHTML=''
      for (const v of ['2d','3d']) {
        const f=document.createElement('iframe')
        f.style='width:960px;height:900px;border:none'
        f.src='/.proxy/?view='+v
        document.body.append(f)
      }`)
    await p.wait("frames[0].document.body?.classList.contains('picking') && frames[1].document.querySelector('#arena.lit')",'雙端嵌入')
    for (const i of [0,1]) {
      await click(i,'online')
      await at(i,"document.querySelector('#password').value="+JSON.stringify(pass)+";void 0")
      if (i) {
        const code=await at(0,"document.querySelector('#connection').textContent.match(/[A-F0-9]{6}/)[0]")
        await at(i,"document.querySelector('#code').value="+JSON.stringify(code)+";void 0")
      }
      await click(i,i?'join':'create')
      await p.wait('frames['+i+"].seen.phase==='lobby'",'進入縮放測試')
    }
    await click(0,'ready')
    await click(1,'ready')
    await p.wait("frames[0].seen.tick>8 && frames[1].seen.tick>8",'等待開始')
    await at(0,"window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyD'}))")
    await p.wait("frames[0].seen.lastInput.move.x>.9",'先送移動')
    // 模擬嵌入容器拖曳寬度。中途又按一次 Q，調整後放開不能補出衝刺。
    await p.evaluate(`(async()=>{
      const el=document.querySelector('iframe'), a=frames[0]
      a.seen.changes=a.seen.cancels=0
      for(let i=1;i<=96;i++) {
        if(i===40 || i===48) a.dispatchEvent(new a.KeyboardEvent(i===40?'keydown':'keyup',{code:'KeyQ'}))
        el.style.width=960-i+'px'
        await new Promise(r=>requestAnimationFrame(r))
      }
    })()`)
    await p.frames(10)
    const report=await at(0,'[seen.changes,seen.cancels,seen.connections,seen.lastInput.move.x,seen.actions.length]')
    const dropped=await at(1,'seen.disconnected ?? false')
    console.log('連續調整 iframe 的事件／取消／連線／最後橫移／招式',report,'中斷',dropped)
    const [changes,cancels,connections,horizontal,actions]=report
    assert.ok(changes>=40)
    assert.ok(cancels>=1 && cancels<=2,'未再次操作時不應反覆送出取消')
    assert.deepEqual([connections,horizontal,actions],[1,0,0])
    assert.equal(dropped,false)
    assert.equal(await at(0,"document.body.matches('.touch.portrait')"),true)
    await at(0,"window.dispatchEvent(new KeyboardEvent('keydown',{code:'Mouse2'}))")
    await p.wait("frames[0].seen.actions.length===1 && frames[1].seen.states.includes('action')",'縮放後立即出招')
    await click(0,'leave')
    await click(1,'exit')
  } finally { await p.close() }
}
// 暫停已中斷那個瀏覽器分頁，另一端和服務照真實時間繼續運作。
async function grace({page,pass},longGrace) {
  const a=await page('/?actor=pip&map=harbor-1',1280,720,probe)
  const b=await page('/.proxy/?actor=ember',1060,710,probe)
  let frozen=false
  try {
    await enter(b,pass,await enter(a,pass))
    await a.click('ready')
    await b.click('ready')
    await b.wait(fighting,'保席試驗開場')
    assert.equal(await a.evaluate('seen.graceMs'),longGrace?30000:10000)
    await b.key('KeyW',true)
    await a.wait('Math.abs(seen.remote.vel.y)>1','斷線前正在移動')
    const start=performance.now()
    await b.evaluate('seen.cut()')
    await a.send('Page.bringToFront')
    await b.send('Page.setWebLifecycleState',{state:'frozen'})
    frozen=true
    await a.wait('seen.connected===1 && !seen.remote.vel.y','離線改為中立')
    const y=await a.evaluate('seen.remote.pos.y')
    await a.mouse('mousePressed',1050,350,'left')
    await a.mouse('mouseReleased',1050,350,'left')
    await a.wait("seen.states.includes('wall')",'斷線期間撞柱落鏢')
    if (longGrace) await a.wait("seen.tick>=1440 && seen.phase==='play'",'超過預設保席與第一次塌陷仍對戰',29000)
    else await a.wait(end,'十秒到期',15000)
    assert.equal(await a.evaluate('seen.remote.pos.y'),y)
    const elapsed=Math.round(performance.now()-start)
    assert.ok(elapsed>=9900)
    assert.deepEqual(await a.evaluate('[seen.connected,seen.forfeit]'),[1,longGrace?null:'B'])
    await b.send('Page.setWebLifecycleState',{state:'active'})
    frozen=false
    await b.send('Page.bringToFront')
    await b.key('KeyW',false)
    if (longGrace) {
      await b.wait("seen.connections===2 && seen.connected===2 && seen.tick>=1440 && "+fighting,'三十秒內回原局')
      await b.wait("document.getElementById('bState').textContent==='鏢落地'",'從第一張快照還原武器')
      assert.deepEqual(await b.evaluate("[seen.firstBack.events,seen.seat,seen.cast.B,seen.map,seen.remote.pos.y]"),[0,'B','ember','harbor-1',y])
      assert.equal(await b.evaluate("seen.states.includes('wall') || seen.states.includes('shrink')"),false)
      await b.wait(lit+" && Number(document.querySelector('#time').textContent)<=21",'重建縮圈後場景')
      await b.capture('grace')
      await b.mouse('mousePressed',680,310,'right')
      await b.mouse('mouseReleased',680,310,'right')
      await a.wait("seen.remote.stance?.kind==='slash' || seen.states.filter(s=>s==='action').length===2",'重接後收到操作')
      await b.click('leave')
      await a.wait(end,'主動離席結算')
    } else {
      assert.match(await a.evaluate("document.getElementById('connection').textContent"),/勝利.*斷線棄權/)
      await b.wait("!document.querySelector('#entry').hidden && !document.querySelector('#password').value",'超時不能再回原席')
      await b.click('exit')
    }
    await a.click('exit')
    console.log('實時保席',longGrace?30:10,'秒，斷線觀察',elapsed,'ms',longGrace?'無歷史事件重接並出招':'逾時棄權並清除入場資料')
  } finally {
    if (frozen) await b.send('Page.setWebLifecycleState',{state:'active'}).catch(()=>{})
    await b.close()
    await a.close()
  }
}
if (process.argv.includes('--mixed')) {
  const {mixed}=await import('./browser-mixed.mjs')
  await runBrowser(false,async ctx=>{
    for (const humans of [2,3]) await mixed(ctx,probe,humans)
  })
}
if (process.argv.includes('--modes')) {
  const {modes}=await import('./browser-modes.mjs')
  await runBrowser(false,async({page,pass})=>modes(page,pass,probe,enter))
}
if (process.argv.some(arg=>['--choices','--choices-control'].includes(arg))) {
  const {choices}=await import('./browser-choices.mjs')
  await runBrowser(false,async({page,pass})=>choices(page,pass,probe,enter))
}
if (process.argv.includes('--online') || !process.argv.some(arg=>['--grace','--mixed','--modes','--choices','--choices-control'].includes(arg))) await runBrowser(false,async({page,pass})=>{
  if (process.argv.includes('--cross-only')) return changeRoom(page,pass)
  const only=process.argv.includes('--resize-only')
  if (!only && !process.argv.includes('--squad-only')) await duel(page,pass)
  if (!only && !process.argv.includes('--duel-only')) {
    await squad(page,pass)
    await changeRoom(page,pass)
  }
  if (!process.argv.includes('--duel-only') && !process.argv.includes('--squad-only')) await resizing(page,pass)
})
if (process.argv.includes('--grace')) {
  for (const longGrace of [false,true]) await runBrowser(false,context=>grace(context,longGrace),{longGrace})
}
