// 僅限本機重建。透過隔離的無頭瀏覽器拍下遊戲模型與透明頭像。
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = fileURLToPath(new URL('../',import.meta.url))
const args = process.argv.slice(2)
const ids = args.filter(arg => arg !== '--write')
const actors = ['pip','bolt','ember']
if (ids.some(id => !['lineup','motion','icons',...actors].includes(id))) {
  throw Error('僅支援 pip、bolt、ember、lineup、motion、icons 和 --write')
}
const browser = [
  join(process.env.ProgramFiles ?? '', 'Google/Chrome/Application/chrome.exe'),
  join(process.env['ProgramFiles(x86)'] ?? '', 'Microsoft/Edge/Application/msedge.exe'),
  '/usr/bin/google-chrome','/usr/bin/chromium','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(existsSync)
if (!browser) throw Error('請在有 Chrome 或 Edge 的電腦執行')
const { output } = await build({
  root, configFile:false, envFile:false, publicDir:false, logLevel:'error',
  build: { target:'es2022', write:false, rollupOptions:{ input:join(root,'tests/cast-render.mjs') } },
})
const models = new Map()
if (!ids.length || ids.includes('motion')) {
  for (const id of actors) models.set('/'+id+'.glb',await readFile(join(root,'cast/glb',id+'.glb')))
}
const server = createServer((req,res) => {
  if (req.url.startsWith('/?')) {
    res.writeHead(200,{'Content-Type':'text/html'}).end(
      '<!doctype html><body style="margin:0"><script type="module" src="/stage.js"></script>')
  } else if (req.url === '/stage.js') res.writeHead(200,{'Content-Type':'text/javascript'}).end(output[0].code)
  else if (models.has(req.url)) res.writeHead(200,{'Content-Type':'model/gltf-binary'}).end(models.get(req.url))
  else res.writeHead(404).end()
})
const snapshots = join(root, 'trials/cast/build')
await mkdir(snapshots, { recursive:true })
const temp = await realpath(tmpdir())
const profile = await mkdtemp(join(temp,'boomerang-studio-'))
const gallery = []
async function capture(id,mode,w,h) {
  const icon = mode === 'icon'
  const name = id+'-'+mode+(icon ? '.webp' : '.png')
  const dest = join(profile,name)
  const child = spawn(browser, [
    '--headless','--no-first-run','--disable-background-networking','--disable-extensions',
    '--disable-component-update','--no-default-browser-check','--force-device-scale-factor=1',
    '--hide-scrollbars','--default-background-color=00000000','--user-data-dir='+profile,
    ...(mode === 'motion' ? ['--virtual-time-budget=3000'] : []),
    '--window-size='+w+','+h,icon ? '--dump-dom' : '--screenshot='+dest,
    'http://127.0.0.1:'+server.address().port+'/?id='+id+'&mode='+mode,
  ], { windowsHide:true, timeout:45_000 })
  let messages = '', result = ''
  child.stdout.on('data', chunk => result += chunk)
  child.stderr.on('data', chunk => messages += chunk)
  await new Promise((resolve,reject) => {
    child.on('error',reject)
    child.on('close',code => code === 0 && (icon || existsSync(dest)) ? resolve() : reject(Error(messages)))
  })
  if (icon) {
    const data = result.split('<output>data:image/webp;base64,')[1]?.split('</output>')[0]
    const bytes = Buffer.from(data ?? '','base64')
    if (bytes.length < 2000 || bytes.toString('ascii',8,16) !== 'WEBPVP8X' || !(bytes[20]&16)
      || bytes.readUIntLE(24,3)+1 !== w || bytes.readUIntLE(27,3)+1 !== h) throw Error('入場頭像缺少透明度或尺寸不符 '+name)
    await writeFile(dest,bytes)
    await copyFile(dest,join(snapshots,name))
    gallery.push([dest,join(root,'cast',id+'.webp')])
    console.log(id,mode,w,h,bytes.length)
    return
  }
  const png = await readFile(dest)
  if (png.length < 20_000 || png.readUInt32BE(0) !== 0x89504e47
    || png.readUInt32BE(16) !== w || png.readUInt32BE(20) !== h
    || mode === 'head' && png[25] !== 6) throw Error('出圖失敗，請確認 WebGL 與視窗尺寸 '+name)
  await copyFile(dest,join(snapshots,name))
  if (mode === 'head') gallery.push([dest,join(root,'cast',id+'.png')])
  if (id === 'cast') gallery.push([dest,join(root,'trials/cast',mode+'.png')])
  console.log(id,mode,w,h,png.length)
}
try {
  await new Promise((resolve,reject) => server.once('error',reject).listen(0,'127.0.0.1',resolve))
  if (!ids.length || ids.includes('lineup')) await capture('cast','lineup',1536,1008)
  if (!ids.length || ids.includes('motion')) await capture('cast','motion',1536,960)
  for (const id of actors) {
    if (!ids.length || ids.includes('icons') || ids.includes(id)) await capture(id,'icon',192,192)
    if (ids.length && !ids.includes(id)) continue
    await capture(id,'views',1260,840)
    await capture(id,'poses',1200,900)
    await capture(id,'head',384,384)
  }
  if (args.includes('--write')) {
    for (const [src,dest] of gallery) await copyFile(src,dest)
  }
} finally {
  server.close()
  if (await realpath(profile) === profile && dirname(profile) === temp && basename(profile).startsWith('boomerang-studio-')) {
    await rm(profile,{ recursive:true,force:true,maxRetries:4 })
  }
}
