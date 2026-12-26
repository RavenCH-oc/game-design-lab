import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { folder, runBrowser } from './chromium.mjs'
import { openCase, closeCase, seek } from './browser-examples.mjs'
import { load, probe } from './browser-cover.mjs'
import { play } from './cover-fixtures.mjs'
import { expand } from '../record.ts'
import { replayTimeline } from '../core/engine.ts'
import { battleFit, screenPoint } from '../ui/projection.ts'
import { overlaps } from './label-metrics.mjs'

const before=process.argv.includes('--edges-control')
const name=before?'before-edges':'edges'
const cases=[
  ['top',{x:1,y:0}],['bottom',{x:-1,y:0}],['left',{x:0,y:-1}],['right',{x:0,y:1}],
]
function run(dir) {
  // 戰例回看比實戰多留一段垂直空間，從更靠外的岸邊投出才能重現同樣的裁切。
  return play('harbor-1','block',t=>{
    if (t<=52) return {move:{x:0,y:dir.y||1}}
    if (dir.x && t>=58 && t<(dir.x>0?160:110)) return {move:dir}
    if (t===170) return {action:{kind:'throw',dir}}
    if (t>=182 && t<200) return {move:{x:dir.y?1:0,y:dir.x?-1:0}}
  }).record
}

function install() {
  const ctx=CanvasRenderingContext2D.prototype, reset=ctx.resetTransform, text=ctx.fillText
  ctx.resetTransform=function() {
    if (this.canvas.id==='board') window.labels=[]
    return reset.call(this)
  }
  ctx.fillText=function(value,x,y,...rest) {
    if (this.canvas.id==='board') {
      const h=Number(this.font.match(/([\d.]+)px/)[1])
      window.labels.push([value,x,y,this.measureText(value).width,h])
    }
    return text.call(this,value,x,y,...rest)
  }
}

const rows=['depth,edge,tick,phase,centerX,centerY,x,y,top,bottom,clipped,overlap,outside']
async function test(page,depth) {
  const p=await page('/?actor=pip'+(depth?'':'&view=2d'),360,740,probe+';('+install.toString()+')()')
  try {
    await p.wait("document.body.classList.contains('picking')"+(depth?" && !!document.querySelector('#arena.lit #depth')":''),'選角')
    for (const [edge,dir] of cases) {
      const record=run(dir), frames=replayTimeline(expand(record))
      await load(p,record)
      const box=await p.evaluate(`(()=>{
        const a=document.querySelector('#board').getBoundingClientRect(), r=document.querySelector('#field').getBoundingClientRect()
        return {x:r.x-a.x,y:r.y-a.y,width:r.width,height:r.height}
      })()`)
      const camera=battleFit(box,true,true)
      let shown=0, clipped=0, outside=0, overlap=0, hovering=0
      for (const {view} of frames) {
        const blade=view.players[0].blade
        if (blade.phase==='held') continue
        assert.notEqual(blade.phase,'down')
        await seek(p,view.tick)
        const labels=await p.evaluate('window.labels')
        const [label]=labels.filter(([value])=>value===({out:'去',hover:'停',back:'回'})[blade.phase])
        assert.equal(labels.length,3)
        const [,x,y,w,h]=label
        const pos=screenPoint(camera,blade.pos)
        const off=pos.x<box.x || pos.x>box.x+box.width || pos.y<box.y || pos.y>box.y+box.height
        const out=labels.some(([,u,v,width,height])=>u<box.x+width/2+3-1e-5 || u>box.x+box.width-width/2-3+1e-5 ||
          v<box.y+height+2-1e-5 || v>box.y+box.height-4+1e-5)
        const clashes=overlaps(labels)
        assert.ok(Math.abs(x-Math.max(box.x+w/2+3,Math.min(box.x+box.width-w/2-3,pos.x)))<1e-5)
        if (blade.phase==='hover' && hovering++===0) await p.capture([name,edge,depth?'3d':'2d'].join('-'))
        rows.push([Number(depth),edge,view.tick,blade.phase,pos.x,pos.y,x,y,box.y+h+2,box.y+box.height-4,Number(off),clashes,Number(out)].join(','))
        shown++; clipped+=Number(off); outside+=Number(out); overlap+=clashes
      }
      assert.ok(clipped>0 && hovering>0)
      console.log(depth?'3D':'2D',edge,{shown,clipped,outside,overlap})
      if (!before) assert.deepEqual([outside,overlap],[0,0])
      await closeCase(p,record.mapId)
    }
  } finally { await p.close() }
}

await runBrowser(false,async ({page})=>{
  for (const depth of [true,false]) await test(page,depth)
  const p=await page('/?actor=pip',1280,720)
  try {
    await p.wait("!!document.querySelector('#arena.lit #depth')",'載入立體場景')
    for (const [map,tick] of [['harbor-1',92],['grove-1',90]]) {
      await openCase(p,map,'4')
      await seek(p,tick)
      await p.capture(name+'-'+map)
      await closeCase(p,map)
    }
  } finally { await p.close() }
  await writeFile(join(folder,name+'.csv'),rows.join('\n')+'\n')
})
