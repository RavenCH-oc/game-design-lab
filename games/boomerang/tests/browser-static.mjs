// 只讀取 --build 寫出的靜態內容，用多層相對位置檢查素材、圖鑑和延遲載入。
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { readFile, readdir } from 'node:fs/promises'
import { extname } from 'node:path'
import { runBrowser } from './chromium.mjs'
import { openCase,closeCase,seek } from './browser-examples.mjs'
import { mapIds } from '../index.ts'

const mount='/samples/arena/v4/'
const dist=new URL('../dist/',import.meta.url)
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript',
  '.json':'application/json','.txt':'text/plain','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml'}
const files=new Map(), cases=new Set(), masterCases=new Set()
for (const folder of ['','assets/']) {
  for (const f of await readdir(new URL(folder,dist),{withFileTypes:true})) {
    if (!folder && f.isDirectory() && f.name==='assets') continue
    const type=types[extname(f.name)]
    assert.ok(f.isFile() && type && !/^(?:tests?|smoke|server|launcher)/.test(f.name),'未預期的靜態檔 '+f.name)
    const name=folder+f.name
    const bytes=await readFile(new URL(name,dist))
    if (f.name.endsWith('.json')) {
      const id=f.name.match(/^(.+)-[-\w]{8}\.json$/)?.[1]
      assert.ok(id)
      const master=id==='combo' || id==='noKick'
      const folder=master?'master/reference':'maps/replays'
      assert.deepEqual(bytes,await readFile(new URL('../trials/'+folder+'/'+id+'.json',import.meta.url)))
      if (master) masterCases.add(id)
      else cases.add(id)
    }
    files.set(mount+name,{type,bytes})
  }
}
assert.equal(cases.size,13)
assert.deepEqual(masterCases,new Set(['combo','noKick']))
assert.deepEqual(files.get(mount+'assets/THREE-LICENSE.txt')?.bytes,await readFile(new URL('../assets/THREE-LICENSE.txt',import.meta.url)))
const requests=new Set(), misses=[]
const policy="default-src 'self'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'"
const server=createServer((req,res)=>{
  const path=req.url.split('?')[0]
  const asset=path===mount?mount+'index.html':path
  const file=files.get(asset)
  if (req.method!=='GET' || !file) {
    misses.push(path)
    res.writeHead(404).end()
    return
  }
  requests.add(asset)
  res.writeHead(200,{'Content-Type':file.type,'Content-Security-Policy':policy,'X-Content-Type-Options':'nosniff'})
  res.end(file.bytes)
})
const note=`{
  window.bad=[]
  window.addEventListener('securitypolicyviolation',e=>bad.push(e.violatedDirective))
}`
const ready="document.body.classList.contains('picking') && document.getElementById('online').hidden"
const world="!!document.querySelector('#arena.lit #depth')"
const loaded=()=>Array.from(requests).filter(path=>path.endsWith('.json')).length
async function check(page) {
  const p=await page(mount+'index.html?game=royale&level=normal&map=kiln-1&bots=flank',1280,720,note)
  try {
    await p.wait(ready+' && '+world,'靜態 3D 首頁')
    assert.equal(loaded(),0)
    assert.deepEqual(await p.evaluate('bad'),[])
    await p.press('#guide')
    await p.wait("document.querySelector('#frame')?.textContent.includes('刻')",'巢狀位置圖鑑')
    await p.press('[data-actor=bolt]')
    await p.choose('action','throw')
    await p.click('step')
    // 斷開展示用 WebGL，實際下載各款大圖、比對當下選角，恢復後回到遊戲。
    await p.evaluate("document.querySelector('#model').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()")
    await p.wait("!document.getElementById('portrait').hidden",'圖鑑回退')
    for (const id of ['pip','ember','bolt']) {
      await p.press('[data-actor='+id+']')
      await p.wait(`(()=>{
        const img=document.querySelector('#portrait img')
        const link=new URL(document.querySelector('#join').href)
        return img.src.includes('/${id}-') && img.complete && img.naturalWidth===384 &&
          link.searchParams.get('actor')==='${id}' && link.searchParams.get('view')==='2d'
      })()`,'圖鑑備援 '+id)
    }
    await p.click('retry')
    await p.wait("document.getElementById('portrait').hidden",'圖鑑恢復')
    assert.deepEqual(await p.evaluate('bad'),[])
    await p.press('#join')
    await p.wait(ready+' && '+world,'從圖鑑回到靜態版')
    assert.deepEqual(await p.evaluate(`[location.pathname,document.querySelector('#picks [aria-pressed=true]').dataset.actor,
      document.body.dataset.map,document.querySelector('#gameType').value,document.querySelector('#wide').checked]`),
      [mount,'bolt','kiln-1','royale',true])
    assert.equal(loaded(),0)
    for (const map of mapIds) for (const group of ['2','4']) {
      await openCase(p,map,group)
      await seek(p,1)
      await closeCase(p,map)
    }
    for (const group of ['kick','double','wipe']) {
      await openCase(p,'harbor-1',group)
      await seek(p,1)
      await closeCase(p,'harbor-1')
    }
    assert.equal(loaded(),13)
    assert.deepEqual(await p.evaluate('bad'),[])
    await p.choose('gameType','duel')
    await p.choose('difficulty','master')
    for (const [i,button] of ['kickDemo','skipDemo'].entries()) {
      await p.press('#menu')
      await p.press('#S2')
      await p.press('#M1')
      await p.evaluate("document.getElementById('masterExamples').scrollIntoView({block:'center'})")
      await p.frames()
      assert.equal(loaded(),13+i)
      await p.press('#'+button)
      await p.wait("document.getElementById('moment').textContent==='第 116 刻' && document.body.classList.contains('reviewing')",'大師戰例')
      assert.equal(loaded(),14+i)
      await seek(p,117)
      assert.equal(await p.evaluate("document.getElementById('reading').textContent.includes('命中')"),i===0)
      await closeCase(p,'harbor-1')
    }
    assert.deepEqual(await p.evaluate('bad'),[])
    await p.resize(360,740,2)
    await p.enableTouch()
    await p.frames()
    await p.choose('gameType','throw')
    await p.press('#go',true)
    await p.wait("document.body.classList.contains('fighting')",'靜態版單機')
    await p.press('#throw',true)
    await p.wait("document.querySelector('#banner strong').textContent==='勝利'",'靜態版點投勝利')
    assert.deepEqual(await p.evaluate('bad'),[])
    await p.navigate(mount+'?view=2d&game=duel')
    await p.wait(ready+" && document.querySelector('#detail').value==='2d'",'平面入口')
    assert.equal(await p.evaluate(world),false)
    await p.navigate(mount+'?classic=1')
    await p.wait("document.body.classList.contains('classic') && document.getElementById('online').hidden",'經典版入口')
    assert.equal(await p.evaluate(world),false)
    assert.deepEqual(await p.evaluate('bad'),[])
  } finally { await p.close() }
}
server.listen(0,'127.0.0.1')
await once(server,'listening')
try {
  await runBrowser(false,async({page})=>check(page),{staticPort:server.address().port})
  assert.deepEqual(misses,[])
  assert.deepEqual([...files.keys()].filter(f=>!requests.has(f)),[mount+'assets/THREE-LICENSE.txt'])
  console.log('靜態子目錄、限制同源、圖鑑往返、13 舊戰例與 2 大師戰例、單機點投勝利、平面與經典入口',
    {files:files.size,requested:requests.size,bytes:Array.from(files.values()).reduce((n,f)=>n+f.bytes.length,0)})
} finally {
  server.close()
  server.closeAllConnections()
  await once(server,'close')
}
