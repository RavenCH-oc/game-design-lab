// 人工延遲只在隔離的兩個試玩頁插入。主機、輸入介面、戰鬥與畫面仍使用打包後的遊戲。
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { createState, step } from '../index.ts'
import { folder, runBrowser } from './chromium.mjs'

function link() {
  const el=id=>document.getElementById(id)
  const now=()=>performance.now()
  const stamp=r=>Math.round((now()-r.zero)*10)/10
  // 同方向按到期時間先後送達。測試停頓時前一個封包會擋住後面的輸入。
  function pipe() {
    const q=[]
    function pump() {
      while (q.length) {
        const left=q[0].due-now()
        if (left>0) { setTimeout(pump,Math.ceil(left)); return }
        q.shift().run()
      }
    }
    return (ms,run)=>{
      if (!ms && !q.length) return run()
      q.push({due:now()+ms,run})
      if (q.length===1) pump()
    }
  }
  function key(slot) {
    if (window.who==='A') {
      const code={dash:'ShiftLeft',melee:'Mouse2',throw:'Mouse0'}[slot]
      for (const type of ['keydown','keyup']) window.dispatchEvent(new KeyboardEvent(type,{code}))
    } else {
      const button=el(slot), box=button.getBoundingClientRect()
      for (const type of ['pointerdown','pointerup']) button.dispatchEvent(new PointerEvent(type,{
        pointerId:12,pointerType:'touch',bubbles:true,cancelable:true,
        clientX:box.x+box.width/2,clientY:box.y+box.height/2,
      }))
    }
  }
  function later(r,slot,ms) {
    setTimeout(()=>{
      if (r!==window.trial || r.done) return
      r.presses.push([stamp(r),slot])
      key(slot)
    },ms)
  }
  let observer
  window.arm=plan=>{
    observer?.disconnect()
    const r=window.trial={plan,started:false,done:false,land:0,presses:[],sent:[],events:[],hud:[],delivered:[],inputs:0}
    observer=new MutationObserver(()=>{
      if (!r.started || r.done) return
      const self=el('aState').textContent, other=el('bState').textContent
      r.hud.push([stamp(r),self,other])
      if (other==='去程' && r.cue===undefined && who!==plan.attacker) {
        r.cue=stamp(r)
        later(r,'melee',plan.wait)
      }
    })
    for (const id of ['aState','bState']) observer.observe(el(id),{childList:true})
  }
  window.WebSocket=class extends window.WebSocket {
    up=pipe()
    down=pipe()
    constructor(...args) {
      super(...args)
      window.dials=(window.dials??0)+1
    }
    set onmessage(listener) {
      super.onmessage=e=>{
        const data=JSON.parse(e.data), r=window.trial
        if (data.type==='seat') window.who=data.seat
        if (data.type==='world') window.lobbyState=[data.mode,data.phase,data.connected.length]
        const deliver=()=>listener.call(this,e)
        if (!r || r.done || data.type!=='world' || (!r.started && data.phase!=='play')) return deliver()
        const {world,events}=data
        if (!r.started) { r.started=true; r.zero=now() }
        for (const {id,event} of events) r.events.push({tick:world.tick,id,event})
        this.down(r.plan.rtt/2,()=>{
          deliver()
          if (world.tick===0 && !r.dash) {
            r.dash=true
            later(r,'dash',80)
          }
          for (const {id,event} of events) {
            r.delivered.push([id,stamp(r)])
            if (event.type==='land' && ++r.land===2) {
              r.line=world.players.map(p=>[p.pos.x,p.pos.y])
              if (who===r.plan.attacker) later(r,'throw',120)
            }
            if (event.type==='parry' && who===event.id) later(r,'throw',700)
          }
          if (data.phase==='end') {
            r.done=true
            r.result=world.result
            r.log=[...el('report').querySelectorAll('.exchange li')].map(li=>li.textContent.trim())
            r.hint=el('report').querySelector('.exchange small')?.textContent ?? ''
            delete r.zero
          }
        })
      }
    }
    send(raw) {
      const r=window.trial, data=JSON.parse(raw)
      if (!r?.started || r.done || data.type!=='input') return super.send(raw)
      const kind=data.input.action?.kind
      r.inputs++
      const item=kind && [stamp(r),kind]
      if (item) r.sent.push(item)
      this.up(r.plan.rtt/2+(kind==='slash'?r.plan.stall:0),()=>{
        if (item && !r.done) item.push(stamp(r))
        if (this.readyState===WebSocket.OPEN) super.send(raw)
      })
    }
  }
}

const direction=id=>({x:id==='A'?1:-1,y:0})
const command=(kind,id)=>({action:{kind,dir:direction(id)}})
function windowOfGuard() {
  const valid=[]
  for (let dt=1;dt<=55;dt++) {
    let s=createState(42,'duel','C150','aurora-1')
    for (let tick=1;tick<=89;tick++) {
      const input=tick===1?{A:command('dash','A'),B:command('dash','B')}:
        tick===40?{A:command('throw','A')}:tick===40+dt?{B:command('slash','B')}:{}
      const n=step(s,input)
      if (n.events.some(e=>e.type==='parry')) {valid.push(dt);break}
      s=n.state
      if (s.result) break
    }
  }
  assert.deepEqual(valid,Array.from({length:13},(_,i)=>37+i))
  return valid
}

function inspect(plan,a,b,valid) {
  assert.deepEqual(a.events,b.events)
  assert.deepEqual(a.result,b.result)
  for (const r of [a,b]) {
    assert.deepEqual(r.plan,plan)
    assert.ok(r.done && r.started)
    assert.deepEqual(r.line,[[-3.5,0],[3.5,0]])
    assert.equal(r.delivered.length,r.events.length)
    assert.deepEqual(r.delivered.map(x=>x[0]),r.events.map((_,i)=>i+1))
    assert.ok(r.log.length>0)
  }
  // 僅從公開的起手事件還原這套固定朝向、沒有移動的操作，逐刻核對公開事件。
  let s=createState(42,'duel','C150','aurora-1')
  for (let t=1;t<=a.events.at(-1).tick;t++) {
    const expected=a.events.filter(e=>e.tick===t).map(e=>e.event)
    const input=Object.fromEntries(expected.filter(e=>e.type==='action').map(e=>[e.id,command(e.kind,e.id)]))
    const n=step(s,input)
    assert.deepEqual(n.events,expected)
    s=n.state
  }
  assert.deepEqual(s.result,a.result)
  const def=plan.attacker==='A'?b:a
  const start=kind=>a.events.find(({event:e})=>e.type==='action' && e.kind===kind)?.tick
  const attack=start('throw'), guard=start('slash')
  const parry=a.events.some(({event:e})=>e.type==='parry')
  assert.ok(attack && def.cue!==undefined)
  const gap=guard===undefined?null:guard-attack
  assert.equal(valid.includes(gap),parry)
  assert.equal(a.result.winner===plan.attacker,!parry)
  const slash=def.sent.find(row=>row[1]==='slash')
  const frames=def.hud.filter(row=>row[1]==='格擋中')
  const shown=frames.length>0
  assert.equal(shown,def.log.some(x=>x.includes('畫面 揮砍')))
  assert.equal(!!guard,def.log.some(x=>/收到 第 \d+ 刻 揮砍/.test(x)))
  const elapsed=(to,from)=>to===undefined||from===undefined?null:Math.round((to-from)*10)/10
  const response=def.events.find(x=>x.event.type==='action' && x.event.kind==='slash')
  const received=def.delivered.find(x=>x[0]===response?.id)?.[1]
  if (def.hint!==undefined) {
    if (parry || !slash) assert.equal(def.hint,'')
    else if (response) assert.ok(def.hint.includes('揮砍有效至第 '+(response.tick+6)+' 刻'))
    else {
      assert.ok(def.hint.includes('未收到伺服器的揮砍事件'))
      assert.ok(def.hint.includes(shown?'畫面已顯示揮砍':'已送出揮砍'))
    }
  }
  return {...plan,attack,gap,parry,shown,issued:!!slash,
    waitMs:elapsed(slash?.[0],def.cue),frameMs:elapsed(frames[0]?.[0],slash?.[0]),
    receiveMs:elapsed(received,slash?.[0]),last:s.tick,winner:a.result.winner}
}

const conditions=[]
for (const rtt of [0,60,100,150,200]) for (const wait of [450,560,630]) for (const attacker of ['A','B']) {
  for (const mode of (conditions.length/2)%2?['B','D+']:['D+','B']) conditions.push({rtt,wait,attacker,mode,stall:0})
}
for (const attacker of ['A','B']) for (const mode of attacker==='A'?['D+','B']:['B','D+']) {
  conditions.push({rtt:150,wait:450,attacker,mode,stall:250})
}
assert.equal(conditions.length,64)
const pilot=process.argv.includes('--pilot')
const guard=process.argv.includes('--guard')
const checkHints=['A','B'].flatMap(attacker=>[
  {mode:'D+',rtt:0,wait:300,stall:0,attacker},
  {mode:'D+',rtt:200,wait:600,stall:0,attacker},
  {mode:'B',rtt:200,wait:600,stall:0,attacker},
  {mode:'D+',rtt:150,wait:450,stall:0,attacker},
])
const valid=windowOfGuard()
const trials=guard?checkHints:pilot?[0,28,38,59,60,63].map(i=>conditions[i]):conditions
const results=[], details=[]
if (process.argv.includes('--verify-delay')) {
  const dir=join(folder,'..')
  const traces=JSON.parse(gunzipSync(await readFile(join(dir,'delay-traces.json.gz'))).toString())
  assert.equal(traces.length,conditions.length)
  const rows=traces.map(({a,b},i)=>inspect(conditions[i],a,b,valid))
  assert.deepEqual(rows,JSON.parse(await readFile(join(dir,'delay.json'),'utf8')))
  console.log('雙端腳本',rows.length,'局',rows.reduce((n,r)=>n+r.last,0),'刻，方案、事件、畫面紀錄、格擋窗口與結果一致')
} else await runBrowser(false,async({page,pass})=>{
  const p=await page('/assets/THREE-LICENSE.txt',1520,740,'('+link.toString()+')()')
  const at=(i,expr)=>p.evaluate('frames['+i+'].eval('+JSON.stringify(expr)+')')
  const both=expr=>Promise.all([0,1].map(i=>at(i,expr)))
  const all=(expr,label)=>p.wait('[0,1].every(i=>frames[i].eval('+JSON.stringify(expr)+'))',label)
  const button=id=>"document.getElementById('"+id+"').click()"
  try {
    await p.evaluate(`document.body.innerHTML='';document.body.style='margin:0;display:flex'
      for(const [actor,w] of [['pip',1160],['bolt',360]]) {
        const f=document.createElement('iframe')
        f.style='width:'+w+'px;height:740px;border:none'
        f.src='/.proxy/?map=aurora-1&actor='+actor
        document.body.append(f)
      }`)
    await all("!!document.querySelector('#arena.lit') && document.body.matches('.picking')",'兩側 3D 就緒')
    await both(button('online'))
    await both("document.getElementById('password').value="+JSON.stringify(pass)+";void 0")
    await at(0,button('create'))
    await p.wait("frames[0].who==='A' && frames[0].lobbyState?.[1]==='lobby'",'房主進場')
    const code=await at(0,"document.getElementById('connection').textContent.match(/[A-F0-9]{6}/)[0]")
    await at(1,"document.getElementById('code').value="+JSON.stringify(code)+";void 0")
    await at(1,button('join'))
    await all("window.lobbyState?.[2]===2",'雙端入房')
    for (const plan of trials) {
      if (await at(0,'lobbyState[0]')!==plan.mode) {
        await at(0,"(()=>{const el=document.getElementById('syncMode');el.value="+JSON.stringify(plan.mode)+";el.dispatchEvent(new Event('change'))})()")
      }
      await all("lobbyState[0]==="+JSON.stringify(plan.mode)+" && !document.getElementById('ready').disabled",'同意目前模式')
      await both('arm('+JSON.stringify(plan)+')')
      await both(button('ready'))
      await all('trial.done','雙方結算')
      const [a,b]=await both('trial')
      assert.deepEqual(await both('dials'),[1,1])
      const row=inspect(plan,a,b,valid)
      results.push(row)
      details.push({a,b})
      const outcome=row.parry?'格擋':row.gap!==null?'出刀未擋下':row.shown?'僅見揮砍':'未見揮砍'
      console.log(results.length,plan.mode,plan.rtt,plan.stall,plan.attacker,plan.wait,row.gap,outcome,row.frameMs,row.receiveMs)
      if (guard) {
        const i=plan.attacker==='A'?1:0
        const hint=(i?b:a).hint
        assert.equal(!!hint,plan.wait!==450)
        console.log('診斷',hint || '格擋成功，無誤判提示')
        if (hint) {
          await both("document.getElementById('connection').textContent='合成連線測試';void 0")
          await at(i,`document.getElementById('numbersPanel').open=true
            document.getElementById('ready').scrollIntoView({block:'start'})`)
          await p.frames(5)
          assert.ok(await at(i,`(()=>{
            const note=document.querySelector('.exchange small')
            const box=note.getBoundingClientRect(), start=note.textContent.indexOf('\\n')
            if (start>0) {
              const range=new Range()
              range.setStart(note.firstChild,start+1)
              range.setEnd(note.firstChild,start+2)
              if (range.getBoundingClientRect().top-box.top<12) return false
            }
            return box.top>=0 && box.bottom<=innerHeight && box.left>=0 && box.right<=innerWidth
          })()`))
          await p.capture('guard-'+(i?'phone':'desktop')+'-'+(row.gap!==null?'early':row.shown?'predicted':'sent'))
        }
      }
    }
    if (!pilot && !guard) {
      await writeFile(join(folder,'delay.json'),JSON.stringify(results,null,2)+'\n')
      await writeFile(join(folder,'delay-traces.json.gz'),gzipSync(JSON.stringify(details)+'\n'))
    }
  } catch (e) {
    const last=await both('window.trial?[trial.plan,trial.presses,trial.hud,trial.events,trial.log]:null')
    console.error('完成局數',results.length,JSON.stringify(last).slice(-2200))
    throw e
  } finally {await p.close()}
})
