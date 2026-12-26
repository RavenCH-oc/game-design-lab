// 僅記錄同源檔名及編碼前後長度，省略網址參數、主機位址和訊息內容。
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { folder, runBrowser } from './chromium.mjs'

function hook() {
  const get = HTMLCanvasElement.prototype.getContext
  window.opened = 0
  window.released = 0
  HTMLCanvasElement.prototype.getContext = function (name,...args) {
    if (this.id === 'depth' && name === 'webgl2') {
      if (window.disableGL) return null
      if (!this.checked) {
        this.checked = true
        window.opened++
        this.addEventListener('webglcontextlost',()=>window.released++)
      }
    }
    return get.call(this,name,...args)
  }
}

function usage() {
  const all = performance.getEntries().filter(e=>e.entryType==='navigation' || e.entryType==='resource')
  const rows = all.map(e=>{
    const url = new URL(e.name)
    if (url.origin !== location.origin) throw Error('載入了不同來源的資源')
    const file = url.pathname.split('/').at(-1).replace(/-[-\w]{8}\./g,'.') || 'index.html'
    return [file,e.decodedBodySize,e.encodedBodySize]
  })
  return {raw:rows.reduce((n,r)=>n+r[1],0),sent:rows.reduce((n,r)=>n+r[2],0),rows}
}

async function transfer(origin) {
  const get = (encoding,method='GET')=>fetch(origin+'/.proxy/',{method,headers:{'Accept-Encoding':encoding}})
  const plain=await get('identity')
  const original=await plain.text()
  assert.match(original,/<body data-online>/)
  assert.equal(plain.headers.get('content-encoding'),null)
  assert.equal(plain.headers.get('vary'),'Accept-Encoding')
  for (const [accept,enabled] of [['GZIP',true],['br, gzip;q=0.45, deflate',true],['gzip;q=0, *',false],['xgzip',false],['identity',false]]) {
    const r=await get(accept)
    assert.equal(r.headers.get('content-encoding'),enabled?'gzip':null)
    const size=Number(r.headers.get('content-length'))
    assert.ok(enabled?size<Buffer.byteLength(original)/2:size===Buffer.byteLength(original))
    assert.equal(await r.text(),original)
    const head=await get(accept,'HEAD')
    assert.equal(head.headers.get('content-length'),String(size))
    assert.equal(await head.text(),'')
  }
}

const report = {}
const stage = "document.querySelector('#arena.lit #depth')?.width>300"
const source = '('+hook.toString()+')();'
const programs = ['actors.js','three-core.js','three-webgl.js','world3d.js']
await runBrowser(false,async ({page,origin})=>{
  await transfer(origin)
  for (const [mode,path] of [['classic','/?classic=1'],['2d','/?view=2d'],['unsupported','/'],['3d','/'],['gallery','/gallery.html']]) {
    const p=await page(path,1280,720,source+(mode==='unsupported'?'window.disableGL=true':''))
    try {
      const gallery = mode==='gallery'
      await p.wait(gallery ? "document.querySelector('#model').width>300" :
        mode==='3d' ? stage : "document.querySelector('#aState').textContent==='持鏢'",mode+' 畫面')
      if (mode==='unsupported') {
        await p.wait("document.querySelector('#renderNote').textContent.includes('2D')",'無繪圖裝置自動回退')
        assert.equal(await p.evaluate("document.querySelector('#guide').search.includes('view=2d')"),true)
      }
      await p.frames(12)
      const r=report[mode]=await p.evaluate('('+usage.toString()+')()')
      const files=r.rows.map(row=>row[0])
      assert.ok(!files.some(s=>s.endsWith('.json') || s==='examples.js'),'戰例只在選擇時載入')
      assert.equal(files.filter(s=>s.endsWith('.webp')).length,3)
      assert.ok(!files.some(s=>s.endsWith('.png')))
      for (const name of programs) {
        const expected=mode==='3d' || (gallery && name!=='world3d.js')
        assert.equal(files.includes(name),expected,mode+' / '+name)
      }
      for (const [file,raw,sent] of r.rows) if (file.endsWith('.js')) {
        assert.ok(sent>0 && sent<raw,file+' 應由本機主機壓縮')
      }
      if (!gallery) assert.equal(await p.evaluate('opened'),Number(mode==='3d'))
      if (mode==='unsupported') {
        await p.choose('gameType','throw')
        await p.click('go')
        await p.wait("document.body.classList.contains('fighting')",'回退後仍能開局')
        await p.click('pause')
        await p.evaluate('window.disableGL=false')
        await p.choose('detail','low')
        await p.wait(stage,'允許重新載入 3D')
        assert.equal(await p.evaluate('opened'),1)
      }
      if (mode==='2d') {
        // 同一輪事件就切回 2D，讓尚未載入完的 3D 模組沒有機會接手畫布。
        await p.evaluate("for (const value of ['high','2d']) { const el=document.querySelector('#detail'); el.value=value; el.dispatchEvent(new Event('change')) }")
        await p.wait('opened===1 && released===1','放棄載入也要釋放 context')
        await p.frames(12)
        assert.equal(await p.evaluate("!document.getElementById('depth')"),true)
        await p.choose('detail','high')
        await p.wait(stage,'中途取消後能重選 3D')
      }
      console.log(mode,r.raw,r.sent,'bytes')
    } finally { await p.close() }
  }
  await writeFile(join(folder,'loading.json'),JSON.stringify(report,null,2)+'\n')
})
