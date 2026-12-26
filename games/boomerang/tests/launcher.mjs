// 限於本機回送測試，真實的預設瀏覽器交給手動試玩。
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const folder=fileURLToPath(new URL('./',import.meta.url))
const game=fileURLToPath(new URL('../play.mjs',import.meta.url))

function windows() {
  const build=env=>spawnSync('cmd.exe',['/d','/c','..\\Start.cmd','--build'],{
    cwd:folder,env,encoding:'utf8',windowsHide:true,timeout:120000,
  })
  // 只有子程序停用 TS。必須在嘗試安裝之前停止。
  const disabled=build({...process.env,NODE_OPTIONS:'--no-experimental-strip-types'})
  assert.equal(disabled.status,1)
  assert.match(disabled.stdout,/TypeScript game files/)
  assert.doesNotMatch(disabled.stdout,/Rebuilding/)
  const first=build(process.env)
  assert.equal(first.status,0,first.stderr.slice(-200))
  const second=build(process.env)
  assert.equal(second.status,0,second.stderr.slice(-200))
  assert.doesNotMatch(second.stdout,/Rebuilding/)
  // 不帶參數執行和雙擊相同的分支。僅在這個子程序將開瀏覽器的呼叫改成網址檢查。
  const stub=new URL('./launcher-open.mjs',import.meta.url).href
  const normal=spawnSync('cmd.exe',['/d','/c','..\\Start.cmd'],{
    cwd:folder,env:{...process.env,NODE_OPTIONS:'--import='+stub},
    encoding:'utf8',windowsHide:true,timeout:30000,
  })
  assert.equal(normal.status,0,normal.stderr.slice(-200))
  const port=normal.stdout.match(/127\.0\.0\.1:(\d+)\//)?.[1]
  assert.ok(port && normal.stdout.includes('OPEN_OK '+port))
  assert.equal((normal.stdout.match(/OPEN_OK/g)??[]).length,1)
  assert.ok(!normal.stdout.includes('Rebuilding'))
  console.log('Windows 無參數啟動、交給系統的網址、連線頁、圖鑑和模擬 Ctrl+C 通過')
  console.log('Windows 由測試子目錄執行，已驗證停用 TS、建置及沿用現有套件。首輪安裝',first.stdout.includes('Rebuilding'))
}

async function occupied(check) {
  const port=check?4174:4173
  const blocker=createServer(socket=>socket.end())
  const host='127.0.0.1'
  try {
    blocker.listen(port,host)
    await once(blocker,'listening')
  } catch (e) {
    if (e.code!=='EADDRINUSE') throw e
    // 若已有程序使用該埠，只驗證新開的服務。絕不連到原程序。
  }
  const child=spawn(process.execPath,[game,check?'--check':'--online'],{cwd:folder,windowsHide:true})
  let log='', failure=''
  child.stdout.on('data',chunk=>log+=String(chunk))
  child.stderr.on('data',chunk=>failure+=String(chunk))
  try {
    const start=performance.now()
    while (!log.includes('Ctrl+C')) {
      if (child.exitCode!==null || performance.now()-start>30000) throw Error('啟動失敗 '+failure.slice(-300))
      await delay(25)
    }
    const dynamic=Number(log.match(/127\.0\.0\.1:(\d+)\//)?.[1])
    assert.ok(Number.isInteger(dynamic) && dynamic>0 && dynamic!==port)
    const root='http://'+host+':'+dynamic
    const doc=await fetch(root+(check?'/tests/smoke.html':'/'),{signal:AbortSignal.timeout(5000)})
    assert.ok(doc.ok)
    const html=await doc.text()
    assert.match(html,check ? /<pre/ : /<body data-online>/)
    assert.equal(/[a-f0-9]{12}\r?\n按 Ctrl/.test(log),!check)
    const gallery=await fetch(root+'/gallery.html',{signal:AbortSignal.timeout(5000)})
    assert.match(await gallery.text(),/id="model"/)
    console.log(check?'測試頁':'連線入口','預設埠已佔用時仍能啟動，圖鑑可用')
  } finally {
    if (child.exitCode===null && child.signalCode===null) {
      const exit=once(child,'exit')
      child.kill()
      await exit
    }
    if (blocker.listening) await new Promise(resolve=>blocker.close(resolve))
  }
}
if (process.platform==='win32') windows()
await occupied(false)
await occupied(true)
