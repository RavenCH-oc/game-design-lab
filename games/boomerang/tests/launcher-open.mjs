// 僅供 launcher.mjs 的隔離子程序使用。核對雙擊時會交給 Windows 的網址，
// 不改 URL 關聯、不開使用者的瀏覽器，也不把臨時入場資料寫到檔案。
import assert from 'node:assert/strict'
import child from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { fileURLToPath } from 'node:url'
import { mock } from 'node:test'

if (process.argv.includes('--open')) {
  assert.equal(process.argv[1].toLowerCase(),fileURLToPath(new URL('../play.mjs',import.meta.url)).toLowerCase())
  assert.deepEqual(process.argv.slice(2),['--online','--open'])
  const original=child.execFile
  // 只替換此測試程序的瀏覽器呼叫。打包及本機服務均走原路徑。
  mock.method(child,'execFile',(name,args,options,done)=>{
    if (name!=='rundll32.exe') return original(name,args,options,done)
    assert.equal(args.length,2)
    assert.equal(args[0],'url.dll,FileProtocolHandler')
    assert.equal(options.windowsHide,true)
    const url=args[1]
    assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/$/)
    async function check() {
      const doc=await fetch(url,{signal:AbortSignal.timeout(5000)})
      assert.ok(doc.ok && (await doc.text()).includes('<body data-online>'))
      const gallery=await fetch(url+'gallery.html',{signal:AbortSignal.timeout(5000)})
      assert.ok(gallery.ok && (await gallery.text()).includes('id="model"'))
      console.log('OPEN_OK',new URL(url).port)
      done(null)
    }
    check().catch(()=>{process.exitCode=1}).finally(()=>process.emit('SIGINT'))
  })
  syncBuiltinESMExports()
}
