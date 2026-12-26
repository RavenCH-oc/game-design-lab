// 快速輪看候場地圖、等待回覆期間連按準備。統計訊息類別和相對時間，不留連線資料。
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { folder } from './chromium.mjs'

const control=process.argv.includes('--choices-control')
function observe() {
  const start=performance.now()
  window.log={closes:0,sent:[]}
  window.arrivals=[]
  window.confirmations=[]
  window.WebSocket=class extends window.WebSocket {
    constructor(...args) {
      super(...args)
      this.addEventListener('close',()=>log.closes++)
    }
    set onmessage(listener) {
      super.onmessage=e=>{
        if (window.hold && JSON.parse(e.data).type==='world') {
          window.arrivals.push(()=>listener.call(this,e))
          return
        }
        if (!window.extraWait) return listener.call(this,e)
        setTimeout(()=>listener.call(this,e),window.extraWait)
      }
    }
    send(raw) {
      const {type,revision}=JSON.parse(raw)
      if (type==='ready') confirmations.push(revision)
      if (type!=='input') log.sent.push([Math.round(performance.now()-start),type])
      return super.send(raw)
    }
  }
}

// 將來賓的更新留在回送途中。房主操作後再按原順序釋放，檢查中途畫面。
async function overlap(page,pass,before,enter,late=false) {
  const a=await page('/?actor=pip&map=harbor-1',1190,720,before)
  const b=await page('/.proxy/?actor=ember',360,740,before)
  try {
    const code=await enter(a,pass)
    await enter(b,pass,code)
    await a.wait("seen.connected===2 && seen.cast.B==='ember'",'兩席候場')
    await a.evaluate('window.hold=true')
    await b.choose('netActor','bolt')
    await a.wait("arrivals.length===1 && seen.cast.B==='bolt'",'先保留來賓換角')
    if (late) {
      // 來賓已看到自己換角，尚未收到其後三次更新。保留其端回覆，以舊方案按準備。
      await b.wait("seen.cast.B==='bolt' && !document.getElementById('ready').disabled",'來賓收到換角確認')
      await b.evaluate('window.hold=true')
    }
    await a.choose('netMap','grove-1')
    await a.choose('syncMode','B')
    await a.choose('netActor','ember')
    await a.wait("arrivals.length===4 && seen.cast.A==='ember'",'依序收到三次房主操作回覆')
    const frames=[]
    for (let i=0;i<4;i++) {
      frames.push(await a.evaluate(`(()=>{
        arrivals.shift()()
        const el=id=>document.getElementById(id)
        return [el('netMap').value,el('syncMode').value,el('netActor').value,
          ...['netMap','syncMode','netActor','ready'].map(id=>el(id).disabled)]
      })()`))
    }
    const conflicts=frames.filter((row,i)=>row.slice(0,3).join('/')!=='grove-1/B/ember' || row[6] !== (i<3)).length
    console.log('四次交錯回覆，還原錯誤欄位或過早允許準備',conflicts)
    let stale
    if (!control) {
      for (let i=0;i<4;i++) assert.deepEqual(frames[i],['grove-1','B','ember',i<1,i<2,i<3,i<3])
      await a.evaluate('window.hold=false')
      if (late) {
        await b.wait("arrivals.length===3 && seen.cast.A==='ember'",'來賓三則更新暫留')
        await b.click('ready')
        await b.wait("confirmations.length===1",'送出之前看到的方案')
        await a.click('ready')
        await b.wait("arrivals.length===4",'主機只接受房主的準備')
        assert.equal(await b.evaluate('seen.phase'),'lobby')
        await b.evaluate("window.hold=false;while(arrivals.length) arrivals.shift()();true")
        const info=await b.evaluate(`[
          document.getElementById('connection').textContent.includes('設定已改，請再準備'),
          document.getElementById('ready').disabled,
          document.getElementById('netMap').value,document.getElementById('syncMode').value,
          document.getElementById('netActor').value,confirmations.length,seen.turns,seen.connections]`)
        const [oldPlan]=await b.evaluate('confirmations'), [newPlan]=await a.evaluate('confirmations')
        stale={oldPlan,newPlan,notice:info[0],waiting:info[1],starts:info[6]}
        console.log('來賓舊方案、房主新方案、重新準備提示、按鈕停用、開局數',stale)
        assert.equal(newPlan-oldPlan,3)
        assert.deepEqual(info.slice(1),[false,'grove-1','B','bolt',1,0,1])
        if (process.argv.includes('--plan-control')) assert.equal(info[0],false)
        else assert.equal(info[0],true)
        // 只截設定和確認提示，房號統一換成範例字串。
        await b.evaluate("document.getElementById('connection').textContent=document.getElementById('connection').textContent.replace(/[A-F0-9]{6}/,'ABC123');void 0")
        await b.capture(process.argv.includes('--plan-control')?'plan-before':'plan-after')
      }
      // 同時看已抵達的公開資料和頁面實際顯示。房主已完成不代表來賓也完成。
      await b.wait(`seen.phase==='lobby' && seen.mode==='B' && seen.map==='grove-1' &&
        seen.cast.A==='ember' && seen.cast.B==='bolt' && !document.getElementById('ready').disabled &&
        document.getElementById('netMap').value==='grove-1' && document.getElementById('syncMode').value==='B' &&
        document.getElementById('netActor').value==='bolt' && document.getElementById('guests').textContent.includes('A · 焰尾')`,
        '來賓看到相同設定')
      await b.click('ready')
      if (!late) await a.click('ready')
      for (const p of [a,b]) {
        await p.wait("seen.phase==='play' && seen.mode==='B' && seen.map==='grove-1'",'同一方案開局')
        assert.deepEqual(await p.evaluate("[seen.cast.A,seen.cast.B,log.closes,seen.turns]"),['ember','bolt',0,1])
      }
      const current=await a.evaluate('confirmations')
      assert.equal(current.length,1)
      const guest=await b.evaluate('confirmations')
      assert.deepEqual(guest,late?[stale.oldPlan,current[0]]:current)
      if (late) stale={...stale,host:current,guest,startsAfter:await b.evaluate('seen.turns')}
    }
    return {test:late?'stale':'overlap',frames,conflicts,stale}
  } finally {
    await b.close()
    await a.close()
  }
}

export async function choices(page,pass,probe,enter) {
  const before=probe+';('+observe.toString()+')()'
  const results=[]
  for (const test of ['map','ready']) {
    const a=await page('/?map=harbor-1',1190,720,before)
    try {
      const code=await enter(a,pass)
      assert.equal(code?.length,6)
      const options=['kiln-1','aurora-1','island-3','harbor-1','grove-1','aurora-1','kiln-1','grove-1','island-3','harbor-1','kiln-1','grove-1']
      if (test==='map') {
        for (const option of options) {
          await a.wait("log.closes || !document.getElementById('netMap').disabled",'可換下一張圖')
          if (await a.evaluate('log.closes')) break
          await a.choose('netMap',option)
          await a.wait('log.closes || seen.setup.mapId==='+JSON.stringify(option),'房間收到地圖')
          await delay(46)
        }
      } else {
        await a.evaluate('window.extraWait=240')
        for (let n=0;n<8;n++) {
          if (await a.evaluate('log.closes')) break
          await a.press('#ready')
          await delay(12)
        }
      }
      await delay(350)
      const result={test,...await a.evaluate('window.log')}
      results.push(result)
      const edits=result.sent.filter(([,type])=>type===test).length
      console.log(test,'送出',edits,'中斷',result.closes)
      if (!control) {
        assert.equal(result.closes,0)
        assert.equal(edits,test==='map'?options.length:1)
        if (test==='map') assert.equal(await a.evaluate('seen.setup.mapId'),options.at(-1))
        else assert.equal(await a.evaluate("document.getElementById('ready').textContent.includes('已準備')"),true)
      }
    } finally { await a.close() }
  }
  results.push(await overlap(page,pass,before,enter))
  if (!control) results.push(await overlap(page,pass,before,enter,true))
  const file=control?'choices-control.json':process.argv.includes('--plan-control')?'plan-before.json':'plan-after.json'
  await writeFile(join(folder,file),JSON.stringify(results,null,2)+'\n')
  if (!control && !process.argv.includes('--plan-control')) {
    await writeFile(join(folder,'choices.json'),JSON.stringify(results.slice(0,3),null,2)+'\n')
  }
}
