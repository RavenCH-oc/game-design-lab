// 同一雙端對戰房連續換同步、地圖與勝方。只比較公開世界，不抄房號或連線資料。
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { folder } from './chromium.mjs'

function watch() {
  window.rounds=[]
  window.WebSocket=class extends window.WebSocket {
    constructor(...args) {
      super(...args)
      this.addEventListener('message',e=>{
        const data=JSON.parse(e.data)
        if (data.type!=='world') return
        const {phase,world,events,cursor,mode,cast}=data
        if (phase==='play' && window.rounds.length<window.seen.turns) window.rounds.push([])
        const frames=window.rounds.at(-1)
        if (frames && frames.at(-1)?.phase!=='end') frames.push({phase,world,events,cursor,mode,cast})
      })
    }
  }
}

// 切分頁可能補發同刻快照。每個常規刻及所有事件刻都應同時送達雙端。
function verify(frames,mode,map,loser) {
  assert.equal(frames[0].world.tick,0)
  assert.equal(frames.at(-1).phase,'end')
  let last=-1
  const worlds=new Map(), events=[]
  const period=mode==='B'?1:3
  for (const f of frames) {
    const {tick}=f.world
    assert.ok(tick>=last)
    assert.equal(f.mode,mode)
    assert.equal(f.world.mapId ?? 'island-3',map)
    assert.equal(f.cast.A,'pip')
    assert.equal(f.cast.B,'ember')
    if (worlds.has(tick)) assert.deepEqual(f.world,worlds.get(tick))
    for (const {id,event} of f.events) {
      assert.equal(id,events.length+1)
      events.push({tick,id,event})
    }
    assert.equal(f.cursor,events.length)
    worlds.set(tick,f.world)
    last=tick
  }
  const required=[]
  for (let t=0;t<=last;t+=period) {
    assert.ok(worlds.has(t),'遺漏常規刻 '+t)
    required.push(t)
  }
  const winner=loser==='A'?'B':'A'
  assert.equal(worlds.get(last).result.winner,winner)
  for (const [type,seat,kind] of [['action','B','slash'],['action','A','throw'],['launch','A'],['action',loser,'dash'],['death',loser]]) {
    assert.ok(events.some(({event:e})=>e.type===type && e.id===seat && e.kind===kind),[mode,map,type,seat,kind].join(' '))
  }
  assert.equal(events.at(-1).event.type,'end')
  const at=(type,kind)=>events.find(({event:e})=>e.type===type && e.kind===kind).tick
  // 第 1 刻含起手，若把事件併入下一個常規快照，非 B 的間距就會有偏差。
  assert.equal(at('launch')-at('action','throw'),8)
  assert.equal(at('death')-at('action','dash'),11)
  assert.equal(at('death'),last)
  const offGrid=[...new Set(events.filter(e=>e.tick%period).map(e=>e.tick))]
  if (period===3) assert.ok(offGrid.length>0)
  return {worlds,summary:{mode,map,winner,last,period,regular:required.length,offGrid,events}}
}

export async function modes(page,pass,probe,enter) {
  const before=probe+';('+watch.toString()+')()'
  const a=await page('/?actor=pip&map=harbor-1',1190,720,before)
  const b=await page('/.proxy/?actor=ember',360,740,before)
  const both=fn=>Promise.all([a,b].map(fn))
  const sequence=[['D+','harbor-1'],['B','kiln-1'],['D','aurora-1'],['C','grove-1'],['A','island-3'],['D+','harbor-1']]
  const results=[]
  try {
    const code=await enter(a,pass)
    assert.ok(code && code.length===6)
    await b.enableTouch()
    await enter(b,pass,code)
    await a.wait("seen.connected===2 && seen.cast.B==='ember'",'同步測試雙端就座')
    for (const [index,[mode,map]] of sequence.entries()) {
      if (index) {
        if (mode==='A') await a.click('original')
        else await a.choose('syncMode',mode)
        await both(p=>p.wait('seen.mode==='+JSON.stringify(mode),'切換同步'))
        await a.choose('netMap',map)
      }
      await both(p=>p.wait("seen.setup.mapId==="+JSON.stringify(map)+" && !document.getElementById('ready').disabled",'雙端可再戰'))
      await b.send('Page.bringToFront')
      await both(p=>p.click('ready'))
      await both(p=>p.wait("seen.phase==='play' && seen.turns==="+(index+1)+" && document.getElementById('meter').dataset.mode==="+JSON.stringify(mode),'同步模式進場'))
      await b.frames(4)
      await b.press('#melee',true)
      await a.send('Page.bringToFront')
      await a.frames(4)
      await a.mouse('mouseMoved',980,350)
      await a.mouse('mousePressed',980,350,'left')
      await a.mouse('mouseReleased',980,350,'left')
      await a.wait("seen.tick>=95 && rounds.at(-1).some(f=>f.events.some(e=>e.event.type==='launch'))",'本局已出手')
      const loser=index%2?'B':'A'
      if (loser==='A') {
        await a.key('KeyA',true)
        await a.key('ShiftLeft',true)
        await a.key('ShiftLeft',false)
        await a.key('KeyA',false)
      } else {
        await b.send('Page.bringToFront')
        await b.frames(4)
        const dash=await b.center('#dash')
        await b.touch('Start',dash)
        await b.touch('Move',{x:dash.x,y:dash.y+68})
        await b.touch('End')
      }
      const [first,second]=await both(async p=>{
        await p.wait("seen.phase==='end' && document.getElementById('lobby').open",'正常結算')
        const word=(p===a)===(loser==='A')?'落敗':'勝利'
        assert.equal(await p.evaluate("document.getElementById('connection').textContent.includes("+JSON.stringify(word)+")"),true)
        assert.equal(await p.evaluate('seen.connections'),1)
        return verify(await p.evaluate('rounds.at(-1)'),mode,map,loser)
      })
      assert.deepEqual(first.summary,second.summary)
      let compared=0
      for (const [tick,world] of first.worlds) if (second.worlds.has(tick)) {
        assert.deepEqual(world,second.worlds.get(tick))
        compared++
      }
      const {last,regular,offGrid,events,winner}=first.summary
      assert.ok(compared>=regular+offGrid.length)
      results.push({...first.summary,compared})
      console.log(mode,map,'勝方',winner,'結算刻',last,'共同快照',compared,'常規',regular,'額外事件刻',offGrid.length,'事件',events.length)
    }
    await writeFile(join(folder,'modes.json'),JSON.stringify(results,null,2)+'\n')
  } finally {
    await b.close()
    await a.close()
  }
}
