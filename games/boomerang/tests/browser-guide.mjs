import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync, gunzipSync } from 'node:zlib'
import { build } from 'vite'
import { runBrowser, folder } from './chromium.mjs'
import { overlaps } from './label-metrics.mjs'
import { mapIds } from '../core/maps.ts'
import { screenPoint } from '../ui/projection.ts'
import { replayTimeline } from '../core/engine.ts'
import { expand } from '../record.ts'

const control=process.argv.includes('--guide-control')
const special=process.argv.includes('--guide-special')
const part=special?'special':'maps'
const edition=control?'before':'after'
const file=tag=>'guide-'+tag+'-'+part+'.json.gz'
const ids=special?['kick','double','wipe']:mapIds.flatMap(map=>[map+'-2',map+'-4'])
const sizes=[[1280,720],[360,740],[800,360]]

// 補查腳圈與非持有鏢身。依每列刻數從同一場重播取得公開位置。
const cache=new Map()
function timeline(id) {
  if (!cache.has(id)) {
    const json=readFileSync(new URL('../trials/maps/replays/'+id+'.json',import.meta.url),'utf8')
    cache.set(id,replayTimeline(expand(JSON.parse(json))))
  }
  return cache.get(id)
}

function metrics(records) {
  const counts=()=>({samples:0,pairs:0,covered:0,self:0,marker:0,weapon:0,jumps:0,overlap:0,out:0,far:0,feet:0,blades:0})
  const total=counts(), screens={}, distances=[]
  for (const {screen,camera,rows,id} of records) {
    const clip=timeline(id)
    const s=screens[screen]??=counts()
    const add=k=>{s[k]++;total[k]++}
    const {area,zoom}=camera
    let last
    for (const {tick,labels,heads,kinds,tip} of rows) {
      const guide=labels[0]
      const [,x,y,w,h]=guide, offset=y-h/2-(tip[2]-.34*zoom)
      add('samples')
      if (heads.some(head=>overlaps([guide,head]))) add('covered')
      if (overlaps([guide,heads[0]])) add('self')
      if (overlaps([guide,tip])) add('marker')
      if (overlaps(labels)) add('overlap')
      const covers=(pos,r)=>{
        const point=screenPoint(camera,pos)
        return overlaps([guide,[0,point.x,point.y+zoom*r,zoom*r*2,zoom*r*2]])
      }
      for (const p of clip[tick].view.players) if (!p.dead) {
        if (covers(p.pos,.43)) add('feet')
        if (p.blade.phase!=='held' && covers(p.blade.pos,.35)) add('blades')
      }
      if (last && tick===last.tick+1) {
        add('pairs')
        if (Math.abs(offset-last.offset)>1.5*h) add('jumps')
      }
      last={tick,offset}
      distances.push(Math.abs(offset))
      if (Math.abs(offset)>Math.max(.9*zoom+.7*h,2*h)+.001) add('far')
      assert.ok(Math.abs(x-Math.max(area.x+w/2+3,Math.min(area.x+area.width-w/2-3,tip[1])))<.001)
      labels.forEach((item,i)=>{
        const [,l,t,width,height]=item
        if (kinds[i]==='weapon' && heads.some(head=>overlaps([item,head]))) add('weapon')
        if (l<area.x+width/2+3-.001 || l>area.x+area.width-width/2-3+.001 ||
            t<area.y+height+2-.001 || t>area.y+area.height-4+.001) add('out')
      })
    }
  }
  distances.sort((a,b)=>a-b)
  console.table({...screens,total})
  console.log('垂直距離 p95／最遠',distances[Math.floor(distances.length*.95)],distances.at(-1))
  return {total,screens}
}

function compare(a,b) {
  assert.equal(a.length,b.length)
  for (const [i,r] of a.entries()) {
    assert.deepEqual([r.screen,r.id,r.camera],[b[i].screen,b[i].id,b[i].camera])
    assert.equal(r.rows.length,b[i].rows.length)
    for (const [j,row] of r.rows.entries()) {
      const other=b[i].rows[j]
      assert.deepEqual([row.tick,row.heads,row.kinds,row.tip],[other.tick,other.heads,other.kinds,other.tip])
      assert.equal(row.labels.length,other.labels.length)
      row.labels.forEach(([text,x,y,w,h],k)=>{
        const [copy,xx,yy,ww,hh]=other.labels[k]
        assert.deepEqual([text,w,h],[copy,ww,hh])
        if (row.kinds[k]==='guide') assert.equal(xx,x)
        if (row.kinds[k]==='actor') assert.deepEqual([x,y],[xx,yy])
      })
    }
  }
  const old=metrics(a), next=metrics(b)
  const x=old.total,y=next.total
  assert.equal(y.out+y.overlap,0)
  if (special) assert.ok(y.covered+y.marker<=x.covered+x.marker)
  else {
    assert.ok(y.covered*2<=x.covered && y.marker*2<=x.marker)
    assert.ok(y.weapon<=x.weapon*1.1 && y.jumps<=.05*y.pairs)
    for (const k of Object.keys(old.screens)) assert.ok(next.screens[k].covered<=old.screens[k].covered)
  }
}
async function load(tag,local) {
  const f=file(tag)
  const raw=local?await readFile(join(folder,f)).catch(()=>readFile(join(folder,'..',f))):await readFile(join(folder,'..',f))
  return JSON.parse(gunzipSync(raw))
}

function observe() {
  const proto=CanvasRenderingContext2D.prototype, draw=proto.fillText, reset=proto.resetTransform
  proto.resetTransform=function(){
    if (this.canvas.id==='board') window.texts=[]
    return reset.call(this)
  }
  proto.fillText=function(text,x,y,...rest){
    if (this.canvas.id==='board') window.texts.push([text,x,y])
    return draw.call(this,text,x,y,...rest)
  }
}

async function sample(page,code,depth,w,h) {
  const mobile=w<=800,screen=(depth?'3d-':'2d-')+w
  const p=await page('/?actor=pip&map=harbor-1&level=still'+(depth?'':'&view=2d'),w,h,'('+observe.toString()+')()')
  try {
    if (mobile) await p.enableTouch()
    await p.wait("document.body.classList.contains('picking')"+(depth?" && !!document.querySelector('#arena.lit #depth')":''),'選角')
    await p.press('#go',mobile)
    await p.wait("document.body.classList.contains('fighting')",'開場')
    await p.frames()
    // 用真正的搖桿移到燈塔側，按住投擲不放，另看模型與提示的實際相對位置。
    if (!special && mobile) {
      const start=await p.center('#stick')
      const drag={x:start.x+(w>h?64:0),y:start.y-(w<h?64:0)}
      await p.touch('Start',start)
      await p.touch('Move',drag)
      await p.evaluate('new Promise(r=>setTimeout(r,850))')
      await p.touch('End')
      await p.frames(6)
      await p.touch('Start',await p.center('#throw'))
      await p.wait("texts.some(([s])=>s==='撞柱')",'貼柱瞄準')
      await p.capture('guide-'+edition+'-'+screen)
      console.log(screen,await p.evaluate('texts'))
      await p.touch('Cancel')
    }
    await p.evaluate(code+';window.collectLabels=guideProbe.collect;true')
    const out=[]
    for (const id of ids) {
      const json=await readFile(new URL('../trials/maps/replays/'+id+'.json',import.meta.url),'utf8')
      const data=await p.evaluate('collectLabels('+json+','+depth+')')
      out.push({screen,id,...data})
    }
    return out
  } finally { await p.close() }
}

if (process.argv.includes('--guide-check')) {
  const after=await load('after',false)
  compare(await load('before',false),after)
  if (!special) {
    const data=await readFile(join(folder,'..','guide-variants.json.gz'))
    for (const [tag,edits] of Object.entries(JSON.parse(gunzipSync(data)))) {
      const variant=structuredClone(after)
      for (const [i,j,k,x,y] of edits) {
        const item=variant[i].rows[j].labels[k]
        item[1]=x
        item[2]=y
      }
      console.log('開發組中間版本',tag)
      metrics(variant)
    }
  }
} else {
  const lib={entry:fileURLToPath(new URL('./guide-sample.mjs',import.meta.url)),formats:['iife'],name:'guideProbe'}
  const bundle=await build({configFile:false,envFile:false,publicDir:false,logLevel:'error',build:{lib,write:false}})
  const code=bundle[0].output.find(item=>item.type==='chunk').code
  const all=[]
  await runBrowser(false,async ({page})=>{
    for (const depth of [true,false]) for (const [w,h] of sizes) all.push(...await sample(page,code,depth,w,h))
  })
  const data=JSON.stringify(all,(_,v)=>typeof v==='number'?+v.toFixed(5):v)
  await writeFile(join(folder,file(edition)),gzipSync(data))
  if (control) metrics(all)
  else compare(await load('before',true),JSON.parse(data))
}
