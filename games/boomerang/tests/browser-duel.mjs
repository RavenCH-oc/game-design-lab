// 使用正式頁面的輸入、回看和相機。僅單機測試控制時鐘增量以重現同一刻出手。
import assert from 'node:assert/strict'
import { runBrowser } from './chromium.mjs'
import { source, start, waitSetup, read } from './browser-round.mjs'
import { seek } from './browser-examples.mjs'
import { battleFit, screenPoint } from '../ui/projection.ts'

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

async function check(page,mobile,flat) {
  const w=mobile?360:1280,h=mobile?740:720
  const p=await page(localLaunch+(flat?'&view=2d':''),w,h,source)
  const press=id=>p.press('#'+id,mobile)
  const code=(flat?'flat':'depth')+'-'+w
  try {
    if(mobile) await p.enableTouch()
    await waitSetup(p)
    if (!flat) await p.wait("document.querySelector('#arena.lit')",'立體場景')
    assert.deepEqual(await p.evaluate(state),['A','original',false])
    await edit(p,mobile,'C','commit',true)
    await p.capture('lab-'+code)
    assert.equal(await p.evaluate("new Set([...document.querySelectorAll('[id]')].map(e=>e.id)).size===document.querySelectorAll('[id]').length"),true)
    await press('restoreDuel')
    assert.deepEqual(await p.evaluate(state),['A','original',false])
    await press('close')
    await waitSetup(p)
    for(const [group,tactics] of [['A','original'],['A','commit'],['B','commit'],['C','original']]) {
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
      await press('back')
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
  } catch(error) {
    await p.capture('duel-failed')
    throw error
  } finally { await p.close() }
}

await runBrowser(false,async({page})=>{
  for(const mobile of [true,false]) for(const flat of [false,true]) await check(page,mobile,flat)
})
