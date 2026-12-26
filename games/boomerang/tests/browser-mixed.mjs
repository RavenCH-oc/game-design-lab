// 兩局使用同一組真人介面。第一局觸控房主先出局，再切換跟看對象。
// 不攔截連線或設定伺服器種子，實際勝方以這一局所有端收到的公開結果為準。
import assert from 'node:assert/strict'
import { actors, seatIds } from '../roster.ts'

export async function mixed({page,pass},probe,humans) {
  const p=await page('/assets/THREE-LICENSE.txt',1160,740,probe)
  const viewers=Array.from({length:humans},(_,i)=>i)
  const each=fn=>Promise.all(viewers.map(fn))
  const at=(i,expr)=>p.evaluate('frames['+i+'].eval('+JSON.stringify(expr)+')')
  const all=(expr,why,ms)=>p.wait('Array.from(document.querySelectorAll("iframe")).every(f=>f.contentWindow.eval('+JSON.stringify(expr)+'))',why,ms)
  const button=(i,id)=>at(i,'document.getElementById("'+id+'").click()')
  const choose=(i,id,value)=>at(i,`(()=>{const el=document.getElementById('${id}');el.value='${value}';el.dispatchEvent(new Event('change'))})()`)
  const tap=async id=>{
    const pos=await at(0,`(()=>{
      const btn=document.getElementById('${id}'), b=btn.getBoundingClientRect()
      const x=b.x+b.width/2,y=b.y+b.height/2
      return {x,y,h:b.height,w:b.width,hit:btn.contains(document.elementFromPoint(x,y))}
    })()`)
    assert.ok(pos.hit && pos.w>=44 && pos.h>=44,id+' '+JSON.stringify(pos))
    await p.touch('Start',pos)
    if (id==='dash') await p.touch('Move',{x:pos.x,y:pos.y+26})
    await p.touch('End')
  }
  const fall=i=>at(i,`(()=>{for (const code of ['KeyA','ShiftLeft'])
    window.dispatchEvent(new KeyboardEvent('keydown',{code}))
    for (const code of ['ShiftLeft','KeyA']) window.dispatchEvent(new KeyboardEvent('keyup',{code}))
  })()`)
  const follow="document.querySelector('#hud .red b').textContent"
  const result="document.getElementById('connection').textContent.split('\\n')[1]"
  const playing="document.body.classList.contains('fighting') && !document.getElementById('lobby').open"
  try {
    await p.enableTouch()
    await p.evaluate(`document.body.innerHTML='';document.body.style='margin:0;display:grid;grid-template-columns:360px 800px;background:#102539'
      for(const [i,actor] of ['pip','bolt','ember'].slice(0,${humans}).entries()){
        const f=document.createElement('iframe')
        f.style=i===0?'width:360px;height:740px;grid-row:span 2;border:0':'width:800px;height:${humans===3?370:740}px;border:0'
        f.src='/.proxy/?game=royale&level=easy&map=harbor-1&actor='+actor+(i===1?'&view=2d':'')
        document.body.append(f)
      }`)
    await all("document.body?.classList.contains('picking') && seen?.connections===0",'所有視角選角')
    await p.wait("frames[0].document.querySelector('#arena.lit') && frames[1].document.querySelector('#detail').value==='2d'",'立體、平面同時載入')
    await each(i=>button(i,'online'))
    await each(i=>at(i,"document.getElementById('password').value="+JSON.stringify(pass)+";void 0"))
    await choose(0,'party','4-'+humans)
    assert.equal(await at(0,"!document.getElementById('netLevelRow').hidden"),true)
    await button(0,'create')
    await p.wait("frames[0].seen.phase==='lobby'",'建立混合房')
    const room=await at(0,"document.getElementById('connection').textContent.match(/[A-F0-9]{6}/)[0]")
    for (const i of viewers.slice(1)) {
      await at(i,"document.getElementById('code').value="+JSON.stringify(room)+";void 0")
      await button(i,'join')
      await p.wait("frames["+i+"].seen.phase==='lobby'",'來賓加入')
    }
    await all("seen.connected==="+humans+" && seen.setup.humans==="+humans+" && seen.setup.level==='easy'",'確認混合房內容')
    await all("[...document.querySelectorAll('#guests small')].filter(x=>x.textContent.includes('簡單 AI')).length==="+(4-humans),'AI 席次')
    assert.deepEqual(await each(i=>at(i,'seen.seat')),seatIds.slice(0,humans))
    for (const round of [1,2]) {
      const mode=round===1?'D+':'B', map=round===1?'harbor-1':'grove-1'
      if (round===2) {
        await choose(0,'syncMode',mode)
        await all("seen.mode==='B'",'切成 B')
        await choose(0,'netMap',map)
        await all("seen.setup.mapId==='grove-1'",'再戰更換地圖')
        await choose(0,'netActor','ember')
        await all("seen.cast.A==='ember'",'再戰更換造型')
        await all("seen.map==='harbor-1' && document.querySelector('#aState').textContent==='已淘汰'",'確認新方案不覆蓋上局結算')
      }
      await each(i=>button(i,'ready'))
      await all(playing+" && seen.turns==="+round+' && seen.tick>=3','所有真人端進入對戰')
      await all("seen.mode==='"+mode+"' && seen.map==='"+map+"' && document.body.dataset.map===seen.map",'戰場和方案相符')
      await p.frames()
      await tap('dash')
      await p.wait("!frames[0].document.querySelector('#notice').hidden",'房主出局並開放跟看')
      assert.ok(await at(0,"seen.actions.at(-1)?.kind==='dash' && seen.actions.at(-1).dir.x<-.99"))
      const was=await at(0,follow),sent=await at(0,'seen.sent')
      const live=await at(0,"[...document.querySelectorAll('#survivors span:not(.out)')].map(x=>x.textContent)")
      assert.ok(live.includes(was) && live.length>=2)
      const next=live[(live.indexOf(was)+1)%live.length]
      await tap('notice')
      await p.frames(10)
      assert.deepEqual(await at(0,"[seen.phase,"+follow+",document.querySelector('#notice').textContent.includes("+follow+")]"),['play',next,true])
      assert.equal(await at(0,'seen.sent'),sent)
      if (round===1) {
        await p.capture('mixed-'+humans,1)
        if (humans===3) {
          await at(0,'seen.cut()')
          await p.wait('frames[1].seen.disconnected','其餘席收到暫時斷線')
          await p.wait('frames[0].seen.connections===2 && frames[0].seen.connected===3 && !frames[0].document.querySelector("#notice").hidden','已淘汰者重連仍可跟看')
          assert.equal(await at(0,'seen.firstBack.events'),0)
          assert.equal(await at(0,'seen.seat'),'A')
        }
      }
      await Promise.all(viewers.slice(1).map(fall))
      await all("seen.phase==='end' && document.querySelector('#lobby').open && seen.result",'等待含 AI 的實際結果',55000)
      const results=await each(i=>at(i,'seen.result'))
      for (const value of results) assert.deepEqual(value,results[0])
      const winner=results[0].winner
      const words=await each(i=>at(i,result))
      for (const [i,line] of words.entries()) {
        assert.match(line,winner?/^落敗 · /:/^平手 · /)
        if (winner) {
          const actor=await at(i,'seen.cast.'+winner)
          assert.ok(line.endsWith(winner+' '+actors[actor].name+'勝出'),line)
        }
      }
      await all("!document.querySelector('#ready').hidden && !document.querySelector('#ready').disabled && document.querySelector('#report').textContent.length>0",'再戰與診斷')
      console.log(humans+' 人 '+(4-humans)+' AI',mode,map,await at(0,'seen.tick'),words)
    }
    await each(i=>button(i,'exit'))
    await all("document.body.classList.contains('picking') && !document.body.classList.contains('linked')",'各自回到單機')
  } catch(error) {
    console.error(await each(i=>at(i,'[document.body.className,seen.seat,seen.phase,seen.tick,seen.mode,seen.connections,seen.actions,seen.states.slice(-8)]').catch(()=>null)))
    throw error
  } finally { await p.close() }
}
