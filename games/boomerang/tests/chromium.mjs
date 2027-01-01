// 只啟動本輪的隔離瀏覽器與 loopback 遊戲，從未連接使用者目前的分頁。
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const game = fileURLToPath(new URL('../',import.meta.url))
const browser = [
  join(process.env.ProgramFiles ?? '', 'Google/Chrome/Application/chrome.exe'),
  join(process.env['ProgramFiles(x86)'] ?? '', 'Microsoft/Edge/Application/msedge.exe'),
  '/usr/bin/google-chrome','/usr/bin/chromium','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(existsSync)

export const folder = join(game, 'trials/arena/build')
export async function until(test, message, timeout = 10000) {
  const start = performance.now()
  while (performance.now() - start < timeout) {
    const value = await test()
    if (value) return value
    await delay(40)
  }
  throw Error('等候逾時，' + message)
}

async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  const close = once(child,'exit')
  child.kill()
  await close
}

async function launchGame(check,longGrace) {
  const child = spawn(process.execPath, [join(game,'play.mjs'),check ? '--check' : '--online', '--port=0',
    ...(longGrace ? ['--reconnect=30'] : [])],
    { cwd:game, windowsHide:true })
  let log = '', error = ''
  child.stdout.on('data', data => log += String(data))
  child.stderr.on('data', data => error += String(data))
  try {
    await until(() => {
      if (child.exitCode !== null) throw Error('啟動失敗 ' + error.slice(-600))
      return log.includes('Ctrl+C')
    },'啟動遊戲',30000)
    return { child, pass:log.match(/([a-f0-9]{12})\r?\n按 Ctrl/)?.[1], port:Number(log.match(/127\.0\.0\.1:(\d+)\//)?.[1]) }
  } catch (error) { await stop(child); throw error }
}

async function protocol(url) {
  const socket = new WebSocket(url)
  const errors = []
  await new Promise((resolve,reject) => {
    socket.onopen = resolve
    socket.onerror = () => reject(Error('隔離瀏覽器無法啟動'))
  })
  let counter = 0
  const pending = new Map(), snapshots = new Map()
  socket.onmessage = ({ data }) => {
    const { id, method, params, result, error, sessionId } = JSON.parse(data)
    if (method === 'HeapProfiler.addHeapSnapshotChunk') snapshots.get(sessionId)?.push(params.chunk)
    if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text)
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error') errors.push(params.args.map(a=>a.value).join(' '))
    if (!id) return
    const reply = pending.get(id)
    if (!reply) return
    pending.delete(id)
    clearTimeout(reply.timer)
    if (error) reply.reject(Error(error.message))
    else reply.resolve(result)
  }
  const call = (method, params={}, sessionId) => new Promise((resolve,reject) => {
    const id = ++counter
    const timer = setTimeout(() => { pending.delete(id); reject(Error(method + ' 逾時')) }, 30000)
    pending.set(id, { resolve, reject, timer })
    socket.send(JSON.stringify({ id,method,params,sessionId }))
  })
  // 只在隔離測試頁取各型別的筆數和自身大小。內容、網頁字串和物件關係不寫入檔案。
  async function heap(sessionId) {
    const parts = []
    snapshots.set(sessionId,parts)
    try {
      await call('HeapProfiler.takeHeapSnapshot',{reportProgress:false},sessionId)
      const { snapshot:{ meta }, nodes } = JSON.parse(parts.join(''))
      const cols=meta.node_fields, key=cols.indexOf('type'), size=cols.indexOf('self_size')
      const types=meta.node_types[key]
      const entries=Object.fromEntries(types.map(t=>[t,[0,0]]))
      for (let i=0;i<nodes.length;i+=cols.length) {
        const row=entries[types[nodes[i+key]]]
        row[0]++
        row[1]+=nodes[i+size]
      }
      return entries
    } finally { snapshots.delete(sessionId) }
  }
  return { socket, errors, call, heap }
}

export async function runBrowser(check, run, { longGrace=false, staticPort } = {}) {
  if (!browser) throw Error('本機需要 Chrome 或 Edge')
  const temp = await realpath(tmpdir())
  const profile = await mkdtemp(join(temp,'boomerang-browser-'))
  let service, chrome, protocolClient
  await mkdir(folder,{recursive:true})
  try {
    // 靜態版測試改連同一測試建立的回送埠，整個流程不啟動遊戲伺服器。
    service = staticPort ? {port:staticPort} : await launchGame(check,longGrace)
    if (!staticPort && !check && !service.pass) throw Error('遊戲未顯示臨時入場密碼')
    const origin = 'http://127.0.0.1:' + service.port
    chrome = spawn(browser,[
      '--headless','--disable-background-networking','--disable-extensions','--no-first-run',
      '--disable-component-update','--no-default-browser-check','--hide-scrollbars','--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding',
      '--remote-debugging-port=0','--user-data-dir=' + profile,'about:blank',
    ],{windowsHide:true})
    let info = ''
    chrome.stderr.on('data', data => { if (info.length < 32000) info += String(data) })
    const endpoint = await until(() => info.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[a-z0-9-]+)/)?.[1],
      '隔離瀏覽器連接',20000)
    protocolClient = await protocol(endpoint)
    const { call, errors } = protocolClient
    console.log((await call('Browser.getVersion')).product)
    async function page(path, width, height, before = '') {
      const { targetId } = await call('Target.createTarget',{url:'about:blank'})
      const { sessionId } = await call('Target.attachToTarget',{targetId,flatten:true})
      const send = (method,params) => call(method,params,sessionId)
      await send('Page.enable')
      await send('Runtime.enable')
      const resize = (width,height,dpr=1) => send('Emulation.setDeviceMetricsOverride',{
        width,height,deviceScaleFactor:dpr,mobile:false,screenWidth:width,screenHeight:height,
      })
      async function evaluate(expression) {
        const r = await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true})
        if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
        return r.result.value
      }
      const wait = (expr, message, timeout) => until(() => evaluate(expr), message, timeout)
      await resize(width,height)
      if (before) await send('Page.addScriptToEvaluateOnNewDocument',{source:before})
      const navigate = async path => {
        if (!path.startsWith('/') || path.startsWith('//')) throw Error('限本機遊戲路徑')
        await send('Page.navigate',{url:origin+path})
        await wait("document.readyState==='complete' && location.origin===" + JSON.stringify(origin),'載入遊戲')
      }
      const frames = (n=3) => evaluate('new Promise(resolve=>{let i='+n+'; function f(){if(--i<=0)resolve(true); else requestAnimationFrame(f)} requestAnimationFrame(f)})')
      const capture = async (name,settle=3) => {
        if (!/^[a-z0-9-]+$/i.test(name)) throw Error('圖片名稱無效')
        if (settle) await frames(settle)
        const { data } = await send('Page.captureScreenshot',{format:'webp',quality:94})
        await writeFile(join(folder,name+'.webp'),Buffer.from(data,'base64'))
      }
      const click = id => evaluate('document.getElementById('+JSON.stringify(id)+').click()')
      const choose = (id,value) => evaluate('(()=>{const el=document.getElementById('+JSON.stringify(id)+');el.value='+
        JSON.stringify(value)+';el.dispatchEvent(new Event("change",{bubbles:true}))})()')
      const close = () => call('Target.closeTarget',{targetId})
      const center = selector => evaluate(`(()=>{
        const el=document.querySelector(${JSON.stringify(selector)})
        const r=el.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2
        const top=document.elementFromPoint(x,y)
        return { x,y,w:r.width,h:r.height,active:el.contains(top),hit:top?.id || top?.tagName }
      })()`)
      const mouse = (type,x,y,button='none') => send('Input.dispatchMouseEvent',{type,x,y,button,clickCount:button==='none'?0:1})
      const key = (code,down) => send('Input.dispatchKeyEvent',{type:down?'keyDown':'keyUp',code})
      const touch = (type,...points) => send('Input.dispatchTouchEvent',{
        type:'touch'+type,touchPoints:points.map(({x,y,id=1})=>({x,y,id})),
      })
      async function press(selector,mobile=false) {
        const b = await center(selector)
        if (!b.active) throw Error('按鈕被遮住或點不到 '+selector)
        if (mobile) { await touch('Start',b); await touch('End') }
        else { await mouse('mousePressed',b.x,b.y,'left'); await mouse('mouseReleased',b.x,b.y,'left') }
      }
      const enableTouch = () => send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5})
      await navigate(path)
      const heap = () => protocolClient.heap(sessionId)
      return {send,resize,evaluate,wait,frames,capture,click,choose,close,navigate,center,mouse,key,touch,press,enableTouch,heap}
    }
    await run({page, pass:service.pass, errors, origin})
    if (errors.length) throw Error(errors.slice(0,5).join('\n'))
  } finally {
    if (protocolClient) {
      const { socket, call, errors } = protocolClient
      if (errors.length) console.error(errors.slice(0,4))
      if (socket.readyState===WebSocket.OPEN) {
        await call('Browser.close').catch(() => {})
        socket.close()
      }
    }
    if (chrome?.exitCode === null) await until(() => chrome.exitCode !== null,'關閉瀏覽器',3000).catch(()=>stop(chrome))
    await stop(service?.child)
    if (await realpath(profile) === profile && dirname(profile) === temp && basename(profile).startsWith('boomerang-browser-')) {
      await rm(profile, { recursive:true,force:true,maxRetries:5 })
    }
  }
}
