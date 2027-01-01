import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { folder, runBrowser } from './chromium.mjs'
import { seek, closeCase, openCase } from './browser-examples.mjs'
import { play, thrown } from './cover-fixtures.mjs'
import { load, probe } from './browser-cover.mjs'
import { settings } from '../core/config.ts'
import { replayTimeline } from '../core/engine.ts'
import { expand } from '../record.ts'
import { battleFit, screenPoint } from '../ui/projection.ts'

const control=process.argv.includes('--scrub-control')
const rows=['antialias,case,pixels,maximum,absolute']
const failures=[]

// 只比對戰場。進度條、選單焦點、文字報讀不在取樣矩形內。
async function image(p,tick) {
  await seek(p,tick)
  const clip=await p.evaluate(`(()=>{
    const {x,y,width,height}=document.querySelector('#field').getBoundingClientRect()
    return {x:Math.ceil(x),y:Math.ceil(y),width:Math.floor(width-1),height:Math.floor(height-1),scale:1}
  })()`)
  return (await p.send('Page.captureScreenshot',{format:'png',clip})).data
}

let antialias=false
// PNG 壓縮串不同時解碼核對像素，列出差異區域及色差供檢查。
async function difference(a,b) {
  const read=async data=>{
    const img=new Image()
    img.src='data:image/png;base64,'+data
    await img.decode()
    const w=img.width,h=img.height
    const c=document.createElement('canvas')
    c.width=w
    c.height=h
    const ctx=c.getContext('2d')
    ctx.drawImage(img,0,0)
    return ctx.getImageData(0,0,w,h)
  }
  const x=await read(a),y=await read(b)
  const examples=[]
  let left=x.width,right=-1,top=x.height,bottom=-1,count=0,max=0,absolute=0
  for (let i=0;i<x.data.length;i+=4) {
    let d=0
    for (let k=i;k<i+4;k++) {
      const delta=Math.abs(x.data[k]-y.data[k])
      absolute+=delta
      d=Math.max(d,delta)
    }
    if (!d) continue
    const u=i/4%x.width,v=Math.floor(i/4/x.width)
    left=Math.min(left,u)
    right=Math.max(right,u)
    top=Math.min(top,v)
    bottom=Math.max(bottom,v)
    if(examples.length<4) examples.push([u,v,Array.from(x.data.slice(i,i+3)),Array.from(y.data.slice(i,i+3))])
    count++
    max=Math.max(max,d)
  }
  return {left,right,top,bottom,count,max,absolute,examples}
}
async function same(p,x,y,what) {
  const metrics=x===y ? {count:0,max:0,absolute:0} : await p.evaluate('('+difference.toString()+')('+JSON.stringify(x)+','+JSON.stringify(y)+')')
  rows.push([Number(antialias),what,metrics.count,metrics.max,metrics.absolute].join(','))
  // 固定單次取樣要求逐像素相同。一般畫質另記下抗鋸齒邊緣差異，
  // 全圖各色頻道絕對差加總不可超過一個黑像素變白的差值。
  if(metrics.absolute>(antialias?3*255:0)) {
    console.log(what,JSON.stringify(metrics))
    failures.push(what)
  }
}

async function verifyLastDeaths(p) {
  const file=new URL('../trials/maps/replays/wipe.json',import.meta.url)
  const {view,events}=replayTimeline(expand(JSON.parse(await readFile(file,'utf8')))).at(-1)
  const area=await p.evaluate(`(()=>{
    const b=document.querySelector('#board').getBoundingClientRect(),r=document.querySelector('#field').getBoundingClientRect()
    return {x:r.x-b.x,y:r.y-b.y,width:r.width,height:r.height}
  })()`)
  const axes=battleFit(area,false,false)
  const points=view.players.map(player=>screenPoint(axes,player.pos))
  const expected=view.players.map(player=>events.some(e=>e.type==='death' && e.id===player.id))
  assert.equal(expected.filter(Boolean).length,2)
  const painted=await p.evaluate(`(()=>{
    const board=document.querySelector('#board'), c=board.getContext('2d')
    return ${JSON.stringify(points)}.map(({x,y})=>
      c.getImageData(Math.round(x),Math.round(y),1,1).data.every(n=>n>250))
  })()`)
  assert.deepEqual(painted,expected,'白叉只出現在當刻新淘汰者的位置')
}
async function check(page,single) {
  const before=rows.length
  const prefix=(control?'before-':'')+(single?'plain-':'')
  const map='harbor-1'
  const noAA = single ? `
    {
      const get=HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext=function(kind,opts) {
        return get.call(this,kind,kind==='webgl2'?{...opts,antialias:false}:opts)
      }
    }` : ''
  const p=await page('/?actor=bolt',1280,720,probe+';'+noAA)
  try {
    await p.wait("document.body.classList.contains('picking') && !!document.querySelector('#arena.lit')",'載入戰例')
    const aa=await p.evaluate("document.getElementById('depth').getContext('webgl2').getContextAttributes().antialias")
    if (single) assert.equal(aa,false)
    antialias=aa
    console.log('多重取樣',aa)
    await load(p,play(map,'block',()=>undefined).record)
    if (process.argv.includes('--scrub-noise')) {
      console.log('取樣區',await p.evaluate("document.getElementById('field').getBoundingClientRect().toJSON()"))
      for (const t of [100,1205,2525,2595]) {
        await seek(p,t-1)
        const ref=await image(p,t)
        for (let i=0;i<6;i++) {
          await seek(p,t-1)
          await same(p,await image(p,t),ref,'重複 '+t+' '+i)
        }
      }
      console.log('相同路徑 24 次重畫，超出上限',failures.length)
      return
    }
    for(const {tick} of settings.stages.slice(1)) {
      await seek(p,tick-1)
      await seek(p,tick)
      const bySteps=await image(p,tick+5)
      if (tick===1200) await p.capture(prefix+'scrub-step')
      const after=await image(p,tick+100)
      const back=await image(p,tick+5)
      if (tick===1200) await p.capture(prefix+'scrub-back')
      await same(p,back,bySteps,'倒帶 '+tick)
      await seek(p,tick-1)
      const late=await image(p,tick+100)
      if (tick===1200) await p.capture(prefix+'scrub-late')
      await same(p,late,after,'略過塌陷 '+tick)
      await seek(p,tick-150)
      const direct=await image(p,tick+5)
      await same(p,direct,bySteps,'直接跳入 '+tick)
    }
    await closeCase(p,map)
    await load(p,thrown(false).record)
    for(const tick of [56,101]) {
      await seek(p,tick-1)
      await seek(p,tick)
      const braking=await image(p,tick+2)
      await seek(p,tick-20)
      await seek(p,tick+12)
      await same(p,braking,await image(p,tick+2),'急停 '+tick)
    }
    await closeCase(p,map)
    await p.evaluate('window.fixture=null')
    await openCase(p,map,'wipe')
    const wipe=await image(p,204)
    await p.capture(prefix+'scrub-wipe')
    await seek(p,203)
    await same(p,wipe,await image(p,204),'全滅')
    if (!control) await verifyLastDeaths(p)
    await closeCase(p,map)
    // 格擋、岸邊彈回、踢落、先出局、拾鏢、同刻踢擊、召回、接鏢及勝利。
    for (const [group,ticks] of [['kick',[162,164,166]],['4',[72,73,82,91,102,133,191,247,348,376]]]) {
      await openCase(p,map,group)
      for (const t of ticks) {
        await seek(p,t-1)
        const forward=await image(p,t)
        await seek(p,0)
        await same(p,forward,await image(p,t),group+'-'+t)
      }
      await closeCase(p,map)
    }
    const samples=rows.slice(before).map(row=>row.split(',').map(Number))
    console.log('跳轉',samples.length,'有色差',samples.filter(r=>r[2]).length,'最大像素數、色階差、總差',
      [2,3,4].map(i=>Math.max(...samples.map(r=>r[i]))))
  } finally {await p.close()}
}

await runBrowser(false,async({page})=>{
  for (const plain of [false,true]) await check(page,plain)
  await writeFile(join(folder,(control?'before-':'')+'scrub.csv'),rows.join('\n')+'\n')
  if (!control) assert.deepEqual(failures,[])
})
