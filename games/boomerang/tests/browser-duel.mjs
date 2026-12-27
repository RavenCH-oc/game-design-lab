// 使用正式頁面的輸入、回看和相機。僅單機測試控制時鐘增量以重現同一刻出手。
import assert from 'node:assert/strict'
import { runBrowser } from './chromium.mjs'
import { source, start, waitSetup, read } from './browser-round.mjs'
import { seek } from './browser-examples.mjs'
import { battleFit, screenPoint } from '../ui/projection.ts'
import { edgeExample } from '../ui/edge-example.ts'
import { Recap } from '../ui/recap.ts'
import { closestTicks, describePassage } from '../ui/ruling.ts'
import { radii } from '../index.ts'

const panel="document.querySelector('#panel')"
const state="[document.querySelector('#radius').value,document.querySelector('#strategy').value,document.querySelector('#fixedDuel').checked]"
const review="document.querySelector('#stage').textContent==='回看'"
const readTick=p=>p.evaluate("document.querySelector('#scrub').valueAsNumber")
const localLaunch='/?map=harbor-1&level=master'
async function edit(p,mobile,group,strategy,fixed) {
  await p.press('#menu',mobile)
  await p.wait('!'+panel+'.hidden','局前設定')
  assert.equal(await p.evaluate("document.querySelector('#duelLab').hidden"),false)
  await p.choose('radius',group)
  if (strategy) await p.choose('strategy',strategy)
  if ((await p.evaluate(state))[2]!==fixed) {
    await p.evaluate("document.querySelector('#fixedDuel').scrollIntoView({block:'center'})")
    await p.frames()
    await p.press('#fixedDuel',mobile)
  }
  assert.deepEqual(await p.evaluate(state),[group,strategy||'original',fixed])
  await p.evaluate(panel+'.scrollTop=0')
  await p.frames()
}

// 僅在測試頁觀察正式 Canvas 畫筆，連同 DPR、線寬與旋轉還原至 CSS 像素。
function observeCircles() {
  const proto=CanvasRenderingContext2D.prototype
  const paths=new WeakMap()
  for(const method of ['resetTransform','beginPath','arc','stroke','fill']) {
    const original=proto[method]
    proto[method]=function(...args) {
      if(this.canvas.id==='board') {
        if(method==='resetTransform') window.circles=[]
        else if(method==='beginPath') paths.delete(this)
        else if(method==='arc') paths.set(this,args)
        else if(paths.has(this)) {
          const [x,y,r]=paths.get(this), m=this.getTransform()
          const point=m.transformPoint({x,y})
          const size=r+(method==='stroke'?this.lineWidth/2:0)
          window.circles.push([method,point.x,point.y,size*Math.hypot(m.a,m.c),size*Math.hypot(m.b,m.d)])
        }
      }
      return original.apply(this,args)
    }
  }
}

async function checkCircles(p,mobile,moment,measuring) {
  const {area,w,h,circles}=await p.evaluate(`(()=>{
    const board=document.querySelector('#board'), box=board.getBoundingClientRect()
    const {x,y,width,height}=document.querySelector('#field').getBoundingClientRect()
    return {area:{x:x-box.x,y:y-box.y,width,height},w:box.width/board.width,h:box.height/board.height,circles}
  })()`)
  const camera=battleFit(area,mobile,mobile)
  const sample=moment.trace[0]
  const limit=sample.radius*camera.zoom
  const center=screenPoint(camera,sample.center)
  const dot=screenPoint(camera,measuring||sample.reason==='hit'?sample.blade:moment.view.players[0].blade.pos)
  const near=(x,y)=>Math.abs(x-y)<0.05
  assert.ok(circles.some(([kind,x,y,rx,ry])=>kind==='stroke' && near(x*w,center.x) && near(y*h,center.y)
    && near(rx*w,limit*(mobile?camera.tilt:1)) && near(ry*h,limit*(mobile?1:camera.tilt))),'腳圈外緣')
  assert.ok(circles.some(([kind,x,y,r])=>kind==='fill' && near(x*w,dot.x) && near(y*h,dot.y) && r*w<=4.3),'鏢心')
}

async function compare(p,mobile,code,group) {
  const press=id=>p.press('#'+id,mobile)
  await edit(p,mobile,group,'original',false)
  if (group==='B') await p.capture('edge-menu-'+code)
  await p.evaluate("document.getElementById('edgeCase').scrollIntoView({block:'center'})")
  await p.frames()
  await press('edgeCase')
  await p.wait("document.querySelector('#stage').textContent==='戰例' && !document.querySelector('#ruling').hidden",'靜止靶')
  const {moments}=edgeExample(radii[group])
  const ticks=closestTicks(Recap.example(moments),'A')
  for (const [i,t] of ticks.entries()) {
    if (i) await press('nearest')
    await p.frames()
    assert.equal(await readTick(p),t)
    assert.equal(await read(p,'reading'),describePassage(moments[t].trace[0]))
    assert.ok((await read(p,'duelMark')).startsWith(group+' '))
    await checkCircles(p,mobile,moments[t],true)
    if (!i) await p.capture('edge-'+group+'-'+code)
    if (i===1 || i===4) await p.capture('edge-'+(i===1?'return':'tilt')+'-'+code)
  }
  await press('measure')
  await seek(p,ticks[0])
  assert.ok(await p.evaluate("document.getElementById('ruling').hidden"))
  await checkCircles(p,mobile,moments[ticks[0]],false)
  await p.capture('field-'+group+'-'+code)
  if (mobile && group==='B') {
    for (const ratio of [2,1]) {
      await p.resize(360,740,ratio)
      await p.frames(5)
      await checkCircles(p,true,moments[ticks[0]],false)
    }
  }
  await press('endReview')
  await waitSetup(p)
  assert.deepEqual(await p.evaluate(state),[group,'original',false])
  assert.equal(await p.evaluate("document.body.dataset.map"),'harbor-1')
}

async function check(page,mobile,flat) {
  const w=mobile?360:1280,h=mobile?740:720
  const p=await page(localLaunch+(flat?'&view=2d':''),w,h,source+';('+observeCircles.toString()+')()')
  const press=id=>p.press('#'+id,mobile)
  const code=(flat?'flat':'depth')+'-'+w
  try {
    if(mobile) await p.enableTouch()
    await waitSetup(p)
    if (!flat) await p.wait("document.querySelector('#arena.lit')",'立體場景')
    assert.deepEqual(await p.evaluate(state),['B','original',false])
    assert.equal(await read(p,'route'),flat?'S0 基準 · 2D P0':'S0 基準 · P2')
    await press('menu')
    await press('leaveSeries')
    await press('close')
    await waitSetup(p)
    assert.equal(await read(p,'route'),'B 候選 · 0.58 m')
    await p.capture('edge-ready-'+code)
    for(const group of ['B','A','C']) await compare(p,mobile,code,group)
    await edit(p,mobile,'C','commit',true)
    await p.capture('lab-'+code)
    assert.equal(await p.evaluate("new Set([...document.querySelectorAll('[id]')].map(e=>e.id)).size===document.querySelectorAll('[id]').length"),true)
    await press('restoreDuel')
    assert.deepEqual(await p.evaluate(state),['A','original',false])
    await press('close')
    await waitSetup(p)
    for(const [group,tactics] of [['A','original'],['A','commit'],['B','original'],['B','commit'],['C','original']]) {
      await edit(p,mobile,group,tactics,true)
      await press('close')
      await waitSetup(p)
      assert.match(await read(p,'route'),/定點/)
      const advance=await start(p)
      await p.frames(4)
      if (mobile) await press('throw')
      else {
        const area=await p.evaluate("document.querySelector('#field').getBoundingClientRect().toJSON()")
        const {x,y}=screenPoint(battleFit(area,false,false),{x:3,y:-1.35})
        await p.mouse('mouseMoved',x,y)
        await p.mouse('mousePressed',x,y,'left')
        await p.mouse('mouseReleased',x,y,'left')
      }
      await advance(9)
      assert.equal(await read(p,'aState'),'去程')
      assert.ok((await read(p,'duelMark')).startsWith(group+' '))
      await advance(24)
      if (tactics==='original') await p.capture('live-'+group+'-'+code)
      await advance(360)
      await p.wait("!document.querySelector('#watch').hidden",'單機結算')
      await press('watch')
      await p.wait(review,'逐刻回看')
      await seek(p,0)
      await press('measure')
      await p.frames(4)
      assert.equal(await read(p,'owner'),'我的鏢')
      await press('nearest')
      await p.frames(4)
      const t=await readTick(p), label=await read(p,'reading')
      console.log(code,group,t,label.replace('\n',' '))
      assert.ok(t>=10)
      assert.ok(label.includes({A:'0.49 m',B:'0.58 m',C:'0.64 m'}[group]))
      if (group==='A' && tactics==='original') {
        assert.equal(t,30)
        assert.match(label,/差 6\.61 cm\n0\.556 m/)
      }
      if (tactics==='commit') {
        assert.equal(t,23)
        assert.match(label,/2\.577 m/)
      }
      await p.capture('judge-'+group+(tactics==='commit'?'-candidate':'')+'-'+code)
      await press('earlier')
      await p.frames()
      assert.equal(await readTick(p),t-1)
      await press('later')
      await p.frames()
      assert.equal(await read(p,'reading'),label)
      await press('owner')
      await p.frames()
      assert.equal(await read(p,'owner'),'對手鏢')
      if (group==='A') {
        await seek(p,tactics==='original'?46:68)
        assert.match(await read(p,'reading'),/去程 · 命中/)
        await p.capture('contact-'+tactics+'-'+code)
      }
      await press('owner')
      await p.frames()
      if (group==='A' && tactics==='commit') {
        await seek(p,58)
        assert.match(await read(p,'reading'),/停留 · 無傷害/)
        await p.capture('hover-'+code)
        await seek(p,66)
        assert.match(await read(p,'reading'),/停留 · 無傷害/)
        await seek(p,67)
        assert.match(await read(p,'reading'),/回程/)
      }
      await seek(p,t)
      if (mobile && group==='A' && tactics==='original') {
        for(const [width,height] of [[800,360],[320,568],[360,740]]) {
          await p.resize(width,height,2)
          await p.frames(5)
          for (const id of ['owner','nearest','measure','earlier','later','playback','rate','endReview']) {
            const rect=await p.center('#'+id)
            assert.ok(rect.active && rect.w>=44 && rect.h>=44 && rect.x+rect.w/2<=width && rect.y+rect.h/2<=height,
              [width,height,id,JSON.stringify(rect)].join('/'))
          }
          assert.equal(await read(p,'reading'),label)
          await p.capture('rotate-'+width+'-'+code)
        }
      }
      await press('measure')
      await p.frames()
      assert.equal(await p.evaluate("document.querySelector('#ruling').hidden"),true)
      await press('endReview')
      await p.wait("document.getElementById('stage').textContent==='終局'",'離開回看')
      if (tactics==='original') {
        const next=await start(p)
        await next(3)
        assert.ok((await read(p,'duelMark')).startsWith(group+' '))
        assert.deepEqual(await p.evaluate(state),[group,tactics,true])
        await press(mobile?'pause':'menu')
        await p.wait('!'+panel+'.hidden','再戰開啟設定')
        assert.equal(await read(p,'gameCount'),'0 場')
        await press('reset')
      } else await press('back')
      await waitSetup(p)
    }
    await edit(p,mobile,'B','commit',true)
    await press('close')
    await waitSetup(p)
    await p.choose('difficulty','normal')
    assert.deepEqual(await p.evaluate(state),['B','original',true])
    await p.choose('gameType','royale')
    assert.deepEqual(await p.evaluate(state),['A','original',false])
    await press('menu')
    assert.equal(await p.evaluate("document.querySelector('#duelLab').hidden"),true)
    assert.equal(await p.evaluate("document.querySelector('#duelMark').hidden"),true)
  } catch(error) {
    await p.capture('duel-failed')
    throw error
  } finally { await p.close() }
}

await runBrowser(false,async({page})=>{
  for(const mobile of [true,false]) for(const flat of [false,true]) await check(page,mobile,flat)
  const classic=await page('/?classic=1',1280,720)
  try {
    await classic.wait("document.body.classList.contains('classic')",'經典版')
    await classic.frames()
    assert.deepEqual(await classic.evaluate(state),['A','original',false])
    assert.ok(await classic.evaluate("document.querySelector('#duelMark').hidden && document.querySelector('#duelLab').hidden"))
  } finally { await classic.close() }
})
