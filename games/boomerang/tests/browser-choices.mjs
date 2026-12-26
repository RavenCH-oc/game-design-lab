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
      const {type}=JSON.parse(raw)
      if (type!=='input') log.sent.push([Math.round(performance.now()-start),type])
      return super.send(raw)
    }
  }
}

// 將來賓的更新留在回送途中。房主操作後再按原順序釋放，檢查中途畫面。
async function overlap(page,pass,before,enter) {
  const a=await page('/?actor=pip&map=harbor-1',1190,720,before)
  const b=await page('/.proxy/?actor=ember',360,740,before)
  try {
    const code=await enter(a,pass)
    await enter(b,pass,code)
    await a.wait("seen.connected===2 && seen.cast.B==='ember'",'兩席候場')
    await a.evaluate('window.hold=true')
    await b.choose('netActor','bolt')
    await a.wait("arrivals.length===1 && seen.cast.B==='bolt'",'先保留來賓換角')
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
    if (!control) {
      for (let i=0;i<4;i++) assert.deepEqual(frames[i],['grove-1','B','ember',i<1,i<2,i<3,i<3])
      await a.evaluate('window.hold=false')
      await b.click('ready')
      await a.click('ready')
      for (const p of [a,b]) {
        await p.wait("seen.phase==='play' && seen.mode==='B' && seen.map==='grove-1'",'同一方案開局')
        assert.deepEqual(await p.evaluate("[seen.cast.A,seen.cast.B,log.closes]"),['ember','bolt',0])
      }
    }
    return {test:'overlap',frames,conflicts}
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
  await writeFile(join(folder,control?'choices-control.json':'choices.json'),JSON.stringify(results,null,2)+'\n')
}
