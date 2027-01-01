// 獨立出圖工具。瀏覽器只讀取本機的單一內嵌頁，從標準輸出取回 WebP。
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { build } from 'vite'

const flags = process.argv.slice(2)
if (flags.some(f=>!['--draft','--write'].includes(f))) throw Error('只支援 --draft 和 --write')
const draft = flags.includes('--draft')
const root = fileURLToPath(new URL('../',import.meta.url))
const browser = [
  join(process.env.ProgramFiles ?? '', 'Google/Chrome/Application/chrome.exe'),
  join(process.env['ProgramFiles(x86)'] ?? '', 'Microsoft/Edge/Application/msedge.exe'),
  '/usr/bin/google-chrome','/usr/bin/chromium','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(existsSync)
if (!browser) throw Error('需要本機 Chrome 或 Edge')
const {output} = await build({
  root, configFile:false, envFile:false, publicDir:false, logLevel:'error',
  build:{target:'es2022', write:false, rollupOptions:{input:join(root,'tests/cast-cover-art.mjs')}},
})
const server = createServer((req,res) => {
  if (req.url === '/') res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(
    '<!doctype html><html lang="zh-Hant"><body data-draft="'+Number(draft)+'"><script type="module" src="/art.js"></script>')
  else if (req.url === '/art.js') res.writeHead(200,{'Content-Type':'text/javascript'}).end(output[0].code)
  else res.writeHead(404).end()
})

function decode(html,id,w,h) {
  const prefix = '<output id="'+id+'">data:image/webp;base64,'
  const b64 = html.split(prefix)[1]?.split('</output>')[0]
  if (!b64) throw Error('繪製失敗 '+(html.match(/<pre>([^<]{1,200})/)?.[1] ?? id))
  const bytes = Buffer.from(b64,'base64')
  if (bytes.length<1800 || bytes.toString('ascii',0,4)!=='RIFF' || bytes.toString('ascii',8,15)!=='WEBPVP8'
    || bytes.readUInt32LE(4)+8!==bytes.length) throw Error('圖片格式錯誤 '+id)
  const extended = bytes.toString('ascii',12,16) === 'VP8X'
  const width = extended ? bytes.readUIntLE(24,3)+1 : bytes.readUInt16LE(26)
  const height = extended ? bytes.readUIntLE(27,3)+1 : bytes.readUInt16LE(28)
  if (width!==w || height!==h) throw Error('圖片尺寸錯誤 '+id)
  console.log(id,w,h,bytes.length)
  return bytes
}
const folder = join(root,'trials/cast')
const cache = join(folder,'cover-lab/build')
await mkdir(cache,{recursive:true})
const temp = await realpath(tmpdir())
const profile = await mkdtemp(join(temp,'boomerang-cover-'))
try {
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
  const {port} = server.address()
  const {stdout} = await promisify(execFile)(browser,[
    '--headless','--no-first-run','--disable-background-networking','--disable-extensions',
    '--disable-component-update','--no-default-browser-check','--user-data-dir='+profile,
    '--dump-dom','http://127.0.0.1:'+port+'/',
  ],{windowsHide:true,timeout:45_000,maxBuffer:12_000_000})
  const hero = decode(stdout,'hero',1440,1080)
  const small = decode(stdout,'small',288,216)
  const title = !draft && decode(stdout,'title',288,216)
  const rows = JSON.parse(stdout.split('<output id="measure">')[1].split('</output>')[0])
  console.table(rows)
  if (rows.length!==4 || rows.some(r=>!r.pixels || (!draft && (r.left<1 || r.right>=287 ||
    r.top<1 || r.bottom>=215 || r.title>0)))) throw Error('有模型未入鏡、遭裁切或進入標題區')
  const file = draft ? 'cover-draft' : 'cover'
  await writeFile(join(cache,file+'.webp'),hero)
  await writeFile(join(cache,file+'-small.webp'),small)
  if (title) await writeFile(join(cache,'cover-title.webp'),title)
  await writeFile(join(cache,file+'.json'),JSON.stringify(rows,null,2)+'\n')
  if (flags.includes('--write')) {
    await writeFile(join(folder,file+'.webp'),hero)
    if (title) await writeFile(join(folder,'cover-title.webp'),title)
  }
} finally {
  server.close()
  if (await realpath(profile) === profile && dirname(profile) === temp && basename(profile).startsWith('boomerang-cover-')) {
    await rm(profile,{recursive:true,force:true,maxRetries:4})
  }
}
