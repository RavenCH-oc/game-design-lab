import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import { folder, runBrowser } from './chromium.mjs'
import { openCase, closeCase, seek } from './browser-examples.mjs'
import { extremes, measure } from './label-metrics.mjs'

const control = process.argv.includes('--labels-control')
const final = process.argv.includes('--labels-final')
assert.ok(!(control && final))
const edition = control ? 'control' : 'aligned'
const maps = ['harbor-1','grove-1','kiln-1','aurora-1','island-3']
const selected = maps.flatMap(map => ['2','4'].map(group=>({ map,group })))
const special = ['kick','double','wipe'].map(group=>({ map:'island-3',group }))
const sizes = [[1280,720],[360,740],[800,360]]

// 只攔截前景畫布。每次重設變換代表下一次繪製，避免把同刻的多幀重複計入。
function listen() {
  const ctx = CanvasRenderingContext2D.prototype
  const reset = ctx.resetTransform, text = ctx.fillText
  ctx.resetTransform = function () {
    if (this.canvas.id === 'board') window.marks = []
    return reset.call(this)
  }
  ctx.fillText = function (value,x,y,...rest) {
    if (this.canvas.id === 'board') {
      const h = Number(this.font.match(/([\d.]+)px/)[1])
      const w = this.measureText(value).width
      if (!h || !w || this.textAlign !== 'center') throw Error('無法量到文字')
      window.marks.push([value,...[x,y,w,h].map(v=>Number(v.toFixed(4)))])
    }
    return text.call(this,value,x,y,...rest)
  }
}

async function collect(first,end) {
  const range = document.getElementById('scrub'), frames = []
  for (let tick=first; tick<end; tick++) {
    range.value = String(tick)
    range.dispatchEvent(new Event('input'))
    await new Promise(requestAnimationFrame)
    if (document.getElementById('moment').textContent !== '第 '+tick+' 刻') throw Error('顯示刻不符 '+tick)
    if (!window.marks.length && tick < Number(range.max)) throw Error('缺少標籤 '+tick)
    frames.push(window.marks)
  }
  return frames
}

const file = (id,part) => 'labels-'+id+'-'+part+'.json.gz'
async function previous(part) {
  const filename = file('control',part)
  const raw = await readFile(join(folder,filename)).catch(()=>readFile(join(folder,'..',filename)))
  return JSON.parse(gunzipSync(raw))
}

async function examine(page,flat,w,h,part,records,before) {
  const screen = (flat ? '2d-' : '3d-')+w
  const p = await page('/?actor=pip&map=harbor-1'+(flat?'&view=2d':''),w,h,'('+listen.toString()+')()')
  const mobile = w <= 800
  try {
    if (mobile) await p.enableTouch()
    await p.wait(flat ? "document.getElementById('detail').value==='2d'" :
      "!!document.querySelector('#arena.lit #depth')",'載入戰場')
    for (const { map,group } of part === 'maps' ? selected : special) {
      await openCase(p,map,group,mobile)
      const last = await p.evaluate("+document.getElementById('scrub').max")
      const frames = []
      for (let start=0;start<=last;start+=90) {
        const q = '('+collect.toString()+')('+start+','+Math.min(start+90,last+1)+')'
        frames.push(...await p.evaluate(q))
      }
      assert.equal(frames.length,last+1)
      assert.ok(frames[0].some(([name])=>name==='A 皮普'))
      const projection = await p.evaluate(`(()=>{
        const box = document.getElementById('field').getBoundingClientRect()
        const view = document.getElementById('board').getBoundingClientRect()
        const body = document.body.classList
        return { x:box.left-view.left, y:box.top-view.top, width:box.width, height:box.height,
          touch:body.contains('touch'), portrait:body.contains('portrait') }
      })()`)
      records.push({ screen,map,group,frames,projection })
      await closeCase(p,map,mobile)
    }
    if (part==='maps') {
      const source = before ?? records
      const key = source.filter(r=>r.screen===screen)
      for (const [index,pos] of Object.entries(extremes(key))) {
        await openCase(p,pos.map,pos.group,mobile)
        await seek(p,pos.tick)
        await p.capture(['labels',edition,screen,index].join('-'))
        await closeCase(p,pos.map,mobile)
      }
    }
    console.log('已核對',screen,part)
  } catch (error) {
    await p.capture('labels-error')
    throw error
  } finally { await p.close() }
}

await runBrowser(false,async ({ page })=>{
  for (const part of control ? ['maps','special'] : [final ? 'special' : 'maps']) {
    const before = control ? undefined : await previous(part)
    const records = []
    for (const flat of [false,true]) for (const [w,h] of sizes) {
      await examine(page,flat,w,h,part,records,before)
    }
    await writeFile(join(folder,file(edition,part)),gzipSync(JSON.stringify(records),{level:9}))
    // 保留案例的對照資料先封存，定案後才看結果。
    if (control && part==='special') continue
    const data = measure(records,before)
    console.log(edition,part,JSON.stringify(data))
    console.log(measure(records,before,'all'),extremes(records))
    if (!control) for (const s of Object.values(data)) {
      assert.equal(s.airShift,0)
      assert.equal(s.collisions,0)
    }
    if (!control && part==='maps') {
      const base = measure(before)
      const all = x => measure(x,x,'all').all.collisions
      assert.ok(all(records) <= all(before)*0.2)
      for (const key in data) {
        assert.equal(data[key].actorDx,0)
        assert.equal(data[key].collisions,0)
        assert.ok(data[key].collisions <= base[key].collisions)
      }
    }
  }
})
