import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { runBrowser, folder } from './chromium.mjs'
import { source, start, waitSetup, read } from './browser-round.mjs'
import { edgeExample } from '../ui/edge-example.ts'
import { createTrial, preview, step, radii, recordReplay, replay } from '../index.ts'
import { heights, planePoint } from '../ui/plane.ts'
import { dist, sub, unit } from '../core/geometry.ts'
import { battleFit, screenPoint, worldPoint } from '../ui/projection.ts'

async function view(p,mobile=false) {
  const area=await p.evaluate("document.querySelector('#field').getBoundingClientRect().toJSON()")
  return battleFit(area,mobile,mobile && area.height>area.width)
}

async function inspect(page) {
  for (const actor of ['pip','bolt','ember']) {
    const p=await page('/?game=block&level=still&actor='+actor,1280,720,source)
    try {
      await waitSetup(p)
      await p.wait("document.querySelector('#arena.lit')",'3D')
      await p.press('#menu')
      await p.choose('radius','B')
      await p.press('#close')
      const advance=await start(p)
      await advance(2)
      const camera=await view(p)
      console.log(actor,camera,screenPoint(camera,{x:2,y:0}))
      await p.capture('silhouette-'+actor)
      const {data}=await p.send('Page.captureScreenshot',{format:'webp',quality:97,clip:{x:490,y:250,width:300,height:155,scale:4}})
      await writeFile(join(folder,'zoom-'+actor+'.webp'),Buffer.from(data,'base64'))
    } finally {await p.close()}
  }
}

// 攔截實際預瞄線和按鍵後鎖定的蓄力線。從 Canvas 的座標及變換還原方向。
function observe() {
  const proto=CanvasRenderingContext2D.prototype
  let points=[], circle
  for (const key of ['resetTransform','beginPath','lineTo','stroke','arc','fill']) {
    const original=proto[key]
    proto[key]=function(...args) {
      if (this.canvas.id==='board') {
        if (key==='resetTransform') { window.lines=[]; window.circles=[] }
        if (key==='beginPath') { points=[]; circle=null }
        if (key==='arc') circle=args
        if (circle && (key==='fill' || key==='stroke')) {
          const m=this.getTransform(), [x,y,r]=circle
          const point=m.transformPoint({x,y})
          const k=this.canvas.clientWidth/this.canvas.width
          window.circles.push({kind:key,arc:r,angle:(circle[3]+circle[4])/2,x:point.x*k,y:point.y*k,r:(r+(key==='fill'?0:this.lineWidth/2))*Math.hypot(m.a,m.c)*k})
        }
        if (key==='lineTo') points.push({x:args[0],y:args[1]})
        if (key==='stroke' && points.length===2) {
          const m=this.getTransform()
          const screen=points.map(p=>m.transformPoint(p).toJSON())
          window.lines.push({width:this.lineWidth,points,screen})
        }
      }
      return original.apply(this,args)
    }
  }
}
const instrument=source+';('+observe.toString()+')()'
// 依三款靜止靶的實際側面截圖手選像素。換高度、換投手位置都不移動靶或瞄點。
const shots=[['helmet',742,315],['chest',742,333],['shoe',742,356],['ground',743,367],['crest',742,303]]
const routes={
  left:[],
  below:[['S',22],['D',51],['S',32]],
  above:[['W',22],['D',51],['W',32]],
  diagonal:[['S',22],['D',14],['S',17]],
}
const vector=l=>unit(sub(l.points[1],l.points[0]))
const line=(p,width)=>p.evaluate('lines.find(l=>Math.abs(l.width-'+width+')<1e-5)')
const expected={P0:[false,true,true,true,false],P1:[false,true,true,false,false],P2:[true,true,false,false,false]}
const lit="document.querySelector('#arena.lit')"
const mark=p=>read(p,'duelMark')
async function select(p,mode,enter=false,mobile=false) {
  await p.press('#menu',mobile)
  await p.wait("!document.getElementById('panel').hidden",'比較選單')
  if (enter) await p.press('#enterPlane',mobile)
  await p.frames()
  await p.press('#'+mode,mobile)
  await p.frames()
  assert.ok(await p.evaluate("document.querySelector('#radius').disabled && document.querySelector('#strategy').disabled"))
  assert.deepEqual(await p.evaluate("['radius','strategy'].map(id=>document.getElementById(id).value)"),['B','original'])
  await p.press('#close',mobile)
  await waitSetup(p)
}

async function shot(p,mode,route,[name,x,y],save) {
  const advance=await start(p)
  let tick=2
  await advance(tick)
  assert.ok((await mark(p)).includes(mode))
  let state=createTrial(42,'block','C150','island-3',{radius:radii.B,tactics:'original'})
  const trace=[], frames=[]
  function runTo(end,input={}) {
    while(state.tick<end && !state.result) {
      const n=step(state,{A:input},[],trace)
      frames.push(n.frame)
      state=n.state
    }
  }
  runTo(tick)
  for (const [key,n] of routes[route]) {
    await p.key('Key'+key,true)
    await advance(tick+=n)
    runTo(tick,{move:{x:+(key==='D'),y:+(key==='S')-+(key==='W')}})
    await p.key('Key'+key,false)
    await advance(tick+=4)
    runTo(tick)
  }
  const camera=await view(p)
  const pos=state.players[0].pos
  const height=heights[mode]
  await p.mouse('mouseMoved',x,y)
  await p.frames()
  if (save) await p.capture('plane-'+mode)
  const preview=await line(p,.075)
  assert.ok(preview)
  const startAt=screenPoint(camera,planePoint(pos,camera,height))
  assert.ok(dist(preview.screen[0],startAt)<0.05,JSON.stringify([route,mode,preview.screen[0],startAt]))
  const cursor={x,y}
  const aim=unit(sub(planePoint(worldPoint(camera,cursor),camera,-height),pos))
  assert.ok(dist(aim,vector(preview))<1e-6,JSON.stringify([route,mode,name,aim,vector(preview)]))
  const ray=unit(sub(preview.screen[1],preview.screen[0]))
  assert.ok(dist(ray,unit(sub(cursor,startAt)))<1e-6)
  await p.mouse('mousePressed',x,y,'left')
  await p.mouse('mouseReleased',x,y,'left')
  await advance(tick+1)
  const locked=await line(p,.12)
  assert.ok(locked)
  const dir=vector(locked)
  assert.ok(dist(dir,vector(preview))<1e-8)
  runTo(tick+1,{action:{kind:'throw',dir}})
  runTo(tick+16)
  await advance(tick+16)
  const dot=screenPoint(camera,planePoint(state.players[0].blade.pos,camera,height))
  assert.ok((await p.evaluate('circles')).some(c=>c.kind==='fill' && c.r<5 && dist(c,dot)<.05),'離手後實際鏢心')
  if (save) await p.capture('flight-'+mode)
  runTo(tick+57)
  const min=Math.min(...trace.filter(v=>v.phase==='out').map(v=>v.distance))
  await advance(tick+57)
  const hit=(await read(p,'aState'))==='勝出'
  assert.equal(hit,state.result?.reason==='out')
  if (route==='left') assert.equal(hit,expected[mode][shots.findIndex(a=>a[0]===name)])
  const record=recordReplay(state,frames)
  assert.deepEqual(replay(record).state,state)
  assert.ok(!JSON.stringify(record).includes('"plane"'))
  if (hit) {
    await p.press('#watch')
    await p.wait("document.querySelector('#stage').textContent==='回看'",'回看')
    assert.equal(await p.evaluate("Number(document.querySelector('#scrub').max)"),state.tick)
    assert.ok((await mark(p)).includes(mode))
    await p.press('#endReview')
    await p.frames()
  }
  const contact=hit?state.tick:null
  if (route==='left' && name==='ground' && mode!=='P0') {
    for (const offset of mode==='P1'?[57]:[60,66,83]) {
      runTo(tick+offset)
      if (offset!==57) await advance(tick+offset)
      const b=state.players[0].blade
      assert.equal(b.phase,mode==='P1'?'down':offset>=66?'back':'hover')
      if (mode==='P2') {
        const at=screenPoint(camera,planePoint(b.pos,camera,height))
        assert.ok((await p.evaluate('circles')).some(c=>c.kind==='fill' && c.r<5 && dist(c,at)<.05),'停留、回程鏢心')
      }
      await p.capture(mode==='P1'?'height-drop':'height-leg-'+offset)
    }
  }
  await p.click('reset')
  await waitSetup(p)
  return {mode,route,name,x,y,pos,dir,min,hit,contact}
}

async function measure(page) {
  const rows=[]
  for (const [actor,target] of [['pip','bolt'],['bolt','ember'],['ember','pip']]) {
    const p=await page('/?game=block&level=still&actor='+actor,1280,720,instrument)
    try {
      await waitSetup(p)
      await p.wait(lit,'3D')
      for (const mode of Object.keys(heights)) {
        await select(p,mode,mode==='P0')
        for (const route of actor==='pip'?Object.keys(routes):['left']) {
          for (const point of shots) {
            const row=await shot(p,mode,route,point,actor==='pip' && route==='left' && point[0]==='helmet')
            rows.push({target,...row})
          }
          console.log(target,mode,route,rows.slice(-shots.length).map(v=>v.hit?'中':v.min.toFixed(3)).join(' '))
        }
      }
    } catch (error) {
      await p.capture('aim-error')
      throw error
    } finally { await p.close() }
  }
  await writeFile(join(folder,'aim.json'),'[\n'+rows.map(row=>'  '+JSON.stringify(row)).join(',\n')+'\n]\n')
}

async function checkReading(p,mode,mobile,sample) {
  const cam=await view(p,mobile), circles=await p.evaluate('circles')
  const point=v=>screenPoint(cam,planePoint(v,cam,heights[mode]))
  const r=sample.radius*cam.zoom*(cam.portrait?cam.tilt:1)
  assert.ok(circles.some(c=>c.kind==='stroke' && dist(c,point(sample.center))<.05 && Math.abs(c.r-r)<.05),'量尺外緣')
  assert.ok(circles.some(c=>c.kind==='fill' && dist(c,point(sample.blade))<.05 && c.r<5),'量尺鏢心')
}

async function interfaces(page,mobile) {
  const width=mobile?360:1280
  const p=await page('/?level=master',width,mobile?740:720,instrument)
  const press=id=>p.press('#'+id,mobile)
  const back=async()=>{ await p.click('reset'); await waitSetup(p) }
  const clip=edgeExample(radii.B).moments
  try {
    if (mobile) await p.enableTouch()
    await waitSetup(p)
    await p.wait(lit,'立體場景')
    assert.match(await read(p,'route'),/S0 基準 · P2/)
    await press('menu')
    await press('leaveSeries')
    await press('close')
    await waitSetup(p)
    await select(p,'P2',true,mobile)
    assert.deepEqual(await p.evaluate("['gameType','difficulty'].map(id=>document.getElementById(id).value)"),['duel','master'])
    await press('menu')
    await press('leavePlane')
    await p.frames()
    await p.choose('radius','C')
    await p.choose('strategy','commit')
    await press('rangePlane')
    await p.frames()
    assert.deepEqual(await p.evaluate("['gameType','difficulty','radius','strategy'].map(id=>document.getElementById(id).value)"),
      ['block','still','B','original'])
    assert.equal(await p.evaluate("document.getElementById('P0').getAttribute('aria-pressed')"),'true')
    await press('close')
    await waitSetup(p)
    for (const mode of ['P0','P1','P2']) {
      await select(p,mode,false,mobile)
      await press('menu')
      if(mode==='P2') await p.capture('height-menu-'+width)
      await p.evaluate("document.getElementById('edgeCase').scrollIntoView({block:'center'})")
      await p.frames()
      await press('edgeCase')
      await p.wait("!document.getElementById('ruling').hidden",'對照量尺')
      await p.frames()
      assert.ok((await mark(p)).includes(mode))
      assert.equal(await read(p,'reading'),'去程 · 命中\n0.580 m ／ 界 0.58 m')
      assert.equal(await p.evaluate("Number(document.getElementById('scrub').value)"),245)
      await checkReading(p,mode,mobile,clip[245].trace[0])
      await p.capture('height-'+mode+'-'+width)
      if (mobile && mode==='P2') {
        for (const [w,h] of [[800,360],[360,740]]) {
          await p.resize(w,h,2)
          await p.frames(6)
          await checkReading(p,mode,true,clip[245].trace[0])
          assert.equal(await read(p,'reading'),'去程 · 命中\n0.580 m ／ 界 0.58 m')
        }
        await p.resize(360,740,1)
        await p.frames()
      }
      await press('endReview')
      await waitSetup(p)
      const advance=await start(p)
      await advance(2)
      if (mobile) await press('throw')
      else {
        await p.mouse('mouseMoved',742,333)
        await p.frames()
        const short=await line(p,.065), ray=await line(p,.075)
        assert.ok(dist(vector(short),vector(ray))<1e-8)
        await p.mouse('mousePressed',742,333,'left')
        await p.mouse('mouseReleased',742,333,'left')
      }
      await advance(3)
      const aim=vector(await line(p,.12))
      if (mobile) assert.ok(dist(aim,{x:1,y:0})<1e-8)
      await advance(18)
      await p.capture('match-'+mode+'-'+width)
      await advance(56)
      await p.wait("!document.getElementById('watch').hidden",'單人結算')
      await press('watch')
      await p.wait("document.querySelector('#stage').textContent==='回看'",'本局回看')
      await press('measure')
      await press('nearest')
      await p.frames()
      assert.ok((await mark(p)).includes(mode))
      assert.equal(await read(p,'reading'),'去程 · 命中\n0.580 m ／ 界 0.58 m')
      await press('endReview')
      await p.frames()
      const again=await start(p)
      await again(2)
      assert.ok((await mark(p)).includes(mode))
      if (mobile) {
        const button=await p.center('#throw')
        await p.touch('Start',button)
        await p.touch('Move',{x:button.x-36,y:button.y-48})
        await p.touch('End')
        await again(3)
        const drag=unit(worldPoint(await view(p,true),{x:-36,y:-48},true))
        assert.ok(dist(vector(await line(p,.12)),drag)<1e-6,'相對拖曳')
        await press('pause')
        await p.wait("!document.getElementById('panel').hidden",'拖曳後開設定')
      } else {
        const cam=await view(p)
        await p.mouse('mouseMoved',742,315)
        await p.key('KeyQ',true)
        await p.frames()
        const expected=unit(sub(worldPoint(cam,{x:742,y:315}),{x:-2,y:0}))
        const dash=preview({x:-2,y:0},expected,2,'island-3')
        const end=screenPoint(cam,dash.pos)
        assert.ok((await p.evaluate('circles')).some(c=>dist(c,end)<.05 && c.kind==='fill'),'Q 落點在地面')
        if (mode==='P2') await p.capture('ground-dash')
        await p.key('KeyQ',false)
        await again(15)
        assert.ok((await p.evaluate('circles')).some(c=>dist(c,screenPoint(cam,planePoint(dash.pos,cam,heights[mode])))<.05),'實際衝刺終點')
        await back()
        const melee=await start(p)
        await melee(2)
        await p.mouse('mousePressed',742,315,'right')
        await p.mouse('mouseReleased',742,315,'right')
        await melee(3)
        const angle=await p.evaluate('circles.find(c=>c.arc===1.45)?.angle')
        assert.ok(Math.abs(angle-Math.atan2(expected.y,expected.x))<1e-6,'揮砍保持地面方向')
      }
      await back()
    }
    await select(p,'P0',false,mobile)
    assert.ok((await read(p,'route')).includes('P0'))
    await press('menu')
    await press('leavePlane')
    await p.frames()
    assert.equal(await p.evaluate("document.getElementById('radius').disabled"),false)
    await p.choose('radius','C')
    await press('enterPlane')
    await p.frames()
    await press('P2')
    await p.frames()
    await press('restoreDuel')
    await p.frames()
    assert.deepEqual(await p.evaluate("['radius','strategy'].map(id=>document.getElementById(id).value)"),['A','original'])
    assert.ok(await p.evaluate("document.getElementById('planeChoices').hidden"))
    await press('close')
    await waitSetup(p)
    await select(p,'P2',true,mobile)
    if (!mobile) {
      const run=await start(p)
      await run(2)
      await p.evaluate("document.getElementById('depth').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()")
      await p.wait("document.getElementById('duelMark').textContent.includes('2D P0')",'WebGL 中斷回退')
      await p.mouse('mouseMoved',742,315)
      await p.frames()
      await p.capture('height-fallback')
      await p.mouse('mousePressed',742,315,'left')
      await p.mouse('mouseReleased',742,315,'left')
      await run(3)
      const ground=unit(sub(worldPoint(await view(p),{x:742,y:315}),{x:-2,y:0}))
      assert.ok(dist(vector(await line(p,.12)),ground)<1e-6)
      await run(58)
      assert.notEqual(await read(p,'aState'),'勝出')
      await back()
    }
    await p.choose('gameType','royale')
    await p.frames()
    assert.ok(await p.evaluate("document.getElementById('planeChoices').hidden && document.getElementById('duelMark').hidden"))
    console.log(width,'局前、量尺、試投、再戰、還原、隔離通過')
  } catch(error) {
    await p.capture('height-error')
    throw error
  } finally { await p.close() }
}

await runBrowser(false,async({page})=>{
  if (process.argv.includes('--inspect')) await inspect(page)
  else {
    if (!process.argv.includes('--aim')) for (const mobile of [true,false]) await interfaces(page,mobile)
    if (!process.argv.includes('--controls')) await measure(page)
  }
})
