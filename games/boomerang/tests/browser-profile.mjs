// 遊戲本身沒有額外監控入口。只在隔離測試頁計數實際 GL 呼叫。
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'vite'
import { fileURLToPath } from 'node:url'
import { folder, runBrowser } from './chromium.mjs'

function install() {
  const gl = WebGL2RenderingContext.prototype
  const names = ['Buffer','Texture','Program','Framebuffer','Renderbuffer','VertexArray','Shader','Sampler']
  const resources = new WeakSet(), all = [], byContext = new WeakMap()
  const row = context => {
    if (!byContext.has(context)) {
      const record = { objects:Object.fromEntries(names.map(k=>[k,0])), created:0, removed:0, draws:0, lost:false }
      byContext.set(context,record)
      all.push(record)
      context.canvas.addEventListener('webglcontextlost',()=>{ record.lost=true })
    }
    return byContext.get(context)
  }
  for (const name of names) {
    const create=gl['create'+name], release=gl['delete'+name]
    gl['create'+name] = function(...args) {
      const obj=create.apply(this,args)
      if (obj && this.canvas.id==='depth') {
        resources.add(obj)
        const r=row(this)
        r.created++
        r.objects[name]++
      }
      return obj
    }
    gl['delete'+name] = function(obj) {
      if (obj && resources.delete(obj)) {
        const r=row(this)
        r.removed++
        r.objects[name]--
      }
      return release.call(this,obj)
    }
  }
  for (const name of ['drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced']) {
    const draw=gl[name]
    gl[name]=function(...args) {
      if (this.canvas.id==='depth') row(this).draws++
      return draw.apply(this,args)
    }
  }
  window.records = all
  window.measureGame = (count,duration) => new Promise(resolve=>{
    let prev, first, last=0
    const record=all.at(-1)
    const values=[], states=new Set()
    function frame(t) {
      if (first===undefined) first=t
      states.add(document.getElementById('bState').textContent)
      const draws=record?.draws ?? 0
      if (prev!==undefined) values.push([Math.round((t-prev)*100)/100,draws-last])
      prev=t
      last=draws
      if (values.length<count || t-first<duration) requestAnimationFrame(frame)
      else resolve({frames:values,states:[...states]})
    }
    requestAnimationFrame(frame)
  })
}
const lit="!!document.querySelector('#arena.lit #depth') && records.at(-1)?.draws>0 && !records.at(-1).lost"
const picking="document.body.classList.contains('picking')"
const game="document.body.classList.contains('fighting')"
const quick=process.argv.includes('--profile-quick')
const report={ runs:[], changes:[], disposed:[] }
const summary=[]
// 與遊戲同一份鎖檔。另建空場景，以免把引擎保留至 context 銷毀的共用資源算到模型上。
const control=fileURLToPath(new URL('./renderer-control.mjs',import.meta.url))
const base=await build({
  configFile:false,envFile:false,publicDir:false,logLevel:'error',
  build:{write:false,lib:{entry:control,formats:['iife'],name:'control'}},
})
const empty=(Array.isArray(base)?base[0]:base).output.find(chunk=>chunk.type==='chunk' && chunk.isEntry).code
const percentile=(ns,q)=>[...ns].sort((a,b)=>a-b)[Math.ceil(q*ns.length)-1]
const source='('+install.toString()+')()'
const screens=quick?[[360,740,2]]:[[1280,720,1],[360,740,2]]
async function screen(p,detail) {
  if (await p.evaluate("document.querySelector('#detail').value")!==detail) await p.choose('detail',detail)
  await p.wait(detail==='2d'?"!document.querySelector('#depth')":lit,'顯示模式 '+detail)
  await p.frames(3)
}
async function rotate(p,detail,w) {
  await p.choose('gameType','royale')
  await screen(p,detail)
  const loop=['harbor-1','grove-1','kiln-1','aurora-1','island-3']
    .flatMap(map=>['pip','bolt','ember'].map(id=>[map,id]))
  const rounds=[]
  for (let cycle=0;cycle<2;cycle++) {
    const readings=[]
    for (const [map,id] of loop) {
      await p.choose('island',map)
      await p.evaluate("document.querySelector('[data-actor="+id+"]').click()")
      await p.frames(3)
      assert.equal(await p.evaluate('document.body.dataset.map'),map)
      const r=await p.evaluate("records.at(-1)")
      assert.ok(!r.lost && r.draws>0 && r.objects.Buffer>0)
      assert.ok(Object.values(r.objects).every(x=>x>=0))
      readings.push({map,id,...r})
    }
    rounds.push(readings)
  }
  report.changes.push({w,detail,rounds})
  // 程式快取在第一次看到材質時可增長。第二趟相同結尾應停在原值。
  const first=rounds[0].at(-1), last=rounds[1].at(-1)
  assert.deepEqual(last.objects,first.objects,'換圖或換角後 GL 物件數持續增加')
  assert.equal(last.created-first.created,last.removed-first.removed)
  console.log('造型與地圖',w,detail,last.created-first.created,'件 GL 物件已成對刪除')
}
async function sample(p,detail,w,h,dpr,kind,pass) {
  const map=kind==='duel'?'harbor-1':'aurora-1'
  await p.choose('gameType',kind)
  await p.choose('island',map)
  await p.choose('difficulty','fixed')
  await p.evaluate("document.querySelector('[data-actor=pip]').click()")
  await screen(p,detail)
  await p.wait(picking,'局前')
  await p.click('go')
  await p.wait(game,'固定投擲開始')
  await p.frames(12)
  const {frames,states}=await p.evaluate('measureGame('+(quick?'30,0':'120,2600')+')')
  const [playing,fighters,actual,initial,drawSize]=await p.evaluate("["+game+",document.querySelector('#survivors').childElementCount,document.querySelector('#detail').value,document.body.dataset.map,[document.querySelector('#depth')?.width,document.querySelector('#depth')?.height]]")
  assert.ok(playing && actual===detail && initial===map)
  assert.equal(fighters,kind==='duel'?2:4)
  if (!quick) assert.ok(states.some(v=>['去程','鏢落地'].includes(v)),'實戰取樣沒看到離手')
  const intervals=frames.slice(0,quick?30:120).map(([dt])=>dt), draws=frames.map(([,n])=>n)
  const label={w,h,dpr,detail,kind,pass,map,drawSize}
  const r={...label,states,n:frames.length,fullP95:percentile(frames.map(([dt])=>dt),.95),
    fullSlow:frames.filter(([dt])=>dt>33.4).length,
    median:percentile(intervals,.5),p95:percentile(intervals,.95),slow:intervals.filter(x=>x>33.4).length,
    calls:percentile(draws,.5),peak:Math.max(...draws)}
  assert.equal(r.calls===0,detail==='2d')
  report.runs.push({...r,frames})
  summary.push(r)
  console.log(w,detail,kind,r.median,r.p95,r.slow,r.calls)
  await p.choose('gameType',kind)
  await p.wait(picking,'換下一局')
}
async function save() {
  await writeFile(join(folder,'profile.json.gz'),gzipSync(JSON.stringify(report)+'\n',{level:9}))
  await writeFile(join(folder,'profile.json'),JSON.stringify(summary,null,2)+'\n')
}
await runBrowser(false, async ({page})=>{
  for (const [w,h,dpr] of screens) {
    const p=await page('/?view=2d',w,h,source)
    try {
      await p.resize(w,h,dpr)
      await p.wait(picking,'選角入口')
      for (const detail of ['high','low']) await rotate(p,detail,w)
      await screen(p,'2d')
      await p.wait('records.length===2 && records.every(r=>r.lost)','換回 2D 後釋放場景')
      for (const pass of quick?[1]:[1,2]) {
        for (const detail of pass===1?['high','low','2d']:['2d','low','high']) {
          for (const kind of pass===1?['duel','royale']:['royale','duel']) await sample(p,detail,w,h,dpr,kind,pass)
        }
      }
      await screen(p,'2d')
      await p.wait('records.every(r=>r.lost)','全部 3D context 已釋放')
      const logs=await p.evaluate('records')
      await p.evaluate(empty)
      await p.wait('records.length==='+ (logs.length+2)+' && records.every(r=>r.lost)','空場景回收')
      const controls=await p.evaluate('records.slice(-2)')
      report.disposed.push({w,logs,controls})
      assert.deepEqual(controls[0].objects,controls[1].objects)
      console.log('空繪圖器中斷前的資源差額',controls[0].objects)
      for (const r of logs) {
        assert.deepEqual(r.objects,controls[0].objects,'切畫質後差額超出空場景')
        assert.equal(r.created-r.removed,controls[0].created-controls[0].removed)
      }
    } finally {
      await save()
      await p.close()
    }
  }
})
