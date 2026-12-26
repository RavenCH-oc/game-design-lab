// 只提供這個遊戲的建置結果，不將開發伺服器或原始碼分享至區網。
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { network } from './server.ts'
import { build } from 'vite'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const args = process.argv.slice(2)
const dynamic = args.includes('--port=0')
const open = args.includes('--open')
if (open) args.splice(args.indexOf('--open'), 1)
if (dynamic) args.splice(args.indexOf('--port=0'), 1)
const online = args.includes('--online'), longGrace = args.includes('--reconnect=30')
const lan = args.includes('--lan'), write = args.includes('--build'), check = args.includes('--check')
if ((write && (open || dynamic)) || args.length !== +online + +lan + +write + +check + +longGrace || (longGrace && !online) || ((write || check) && args.length > 1)) {
  throw Error('請使用 node games/boomerang/play.mjs [--build | --check | --online [--lan] [--reconnect=30] | --lan] [--port=0] [--open]')
}
const root = fileURLToPath(new URL('./', import.meta.url))
const input = [root + 'index.html', root + 'gallery.html']
if (check) input.push(root + 'tests/smoke.html')
const output = await build({
  root, configFile: false, envFile: false, publicDir: false, base: './',
  plugins: [{
    name: 'boomerang-credits',
    generateBundle() {
      const fileName = 'assets/THREE-LICENSE.txt'
      this.emitFile({ type: 'asset', fileName, source: readFileSync(root + fileName) })
    },
  }],
  build: { write, assetsInlineLimit: 0, rollupOptions: { input, output: {
    // 讓三維函式庫可獨立於角色和戰場替換，2D 入口不預載這兩個檔案。
    manualChunks(id) {
      if (id.endsWith('/three/build/three.core.js')) return 'three-core'
      if (id.endsWith('/three/build/three.module.js')) return 'three-webgl'
    },
  } } },
})
if (!write) {
  const types = { js: 'text/javascript', css: 'text/css', html: 'text/html', svg: 'image/svg+xml',
    png: 'image/png', webp: 'image/webp', glb: 'model/gltf-binary', txt: 'text/plain', json:'application/json' }
  // 僅預先壓縮固定建置內容一次。對局和連線訊息沿用原本的傳輸。
  const files = new Map(output.output.map(item => {
    const mime = types[item.fileName.split('.').pop()] ?? 'application/octet-stream'
    let body = item.type === 'chunk' ? item.code : item.source
    if (online && item.fileName === 'index.html') body = String(body).replace('<body>', '<body data-online>')
    const data = Buffer.from(body)
    const type = mime.startsWith('text/') ? mime + '; charset=utf-8' : mime
    const gzip = data.length > 1024 && (mime.startsWith('text/') || mime === types.svg || mime === types.json) ? gzipSync(data) : null
    return ['/' + item.fileName, { type, data, gzip }]
  }))
  const server = createServer((req, res) => {
    const path = req.url.split('?')[0]
    const key = online ? path.replace(/^\/\.proxy\//, '/') : path
    const file = files.get(key === '/' ? '/index.html' : key)
    if (!file || !['GET', 'HEAD'].includes(req.method)) { res.writeHead(404).end(); return }
    const match = /(?:^|,)\s*gzip\s*(?:;\s*q\s*=\s*([.\d]+))?\s*(?:,|$)/i.exec(req.headers['accept-encoding'] ?? '')
    const compress = file.gzip && match && Number(match[1] ?? '1') > 0
    const bytes = compress ? file.gzip : file.data
    if (compress) res.setHeader('Content-Encoding','gzip')
    if (file.gzip) res.setHeader('Vary','Accept-Encoding')
    res.writeHead(200, { 'Content-Type': file.type, 'Content-Length':bytes.length,
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
    res.end(req.method === 'HEAD' ? undefined : bytes)
  })
  const password = randomBytes(6).toString('hex')
  if (online) {
    server.maxConnections = 48
    const service = network(server, password, { graceMs: longGrace ? 30_000 : 10_000 })
    process.once('SIGINT', () => {
      service.stop()
      server.close()
      server.closeAllConnections()
    })
  }
  const host = lan ? '0.0.0.0' : '127.0.0.1'
  server.once('error', error => {
    if (error.code !== 'EADDRINUSE' || dynamic || lan) throw error
    console.log('預設連接埠正在使用，保留原程序並改用本機空埠。')
    server.listen(0, host)
  })
  server.once('listening', () => {
    const { port } = server.address()
    console.log(check ? '瀏覽器測試 http://127.0.0.1:' + port + '/tests/smoke.html' : '電腦 http://127.0.0.1:' + port + '/')
    if (online) console.log('臨時入場密碼（只私下告知對手）', password)
    if (lan) {
      for (const nic of Object.values(networkInterfaces()).flat()) {
        if (nic?.family === 'IPv4' && !nic.internal) console.log('可信區網 http://' + nic.address + ':' + port + '/')
      }
    }
    console.log('按 Ctrl+C 結束')
    if (open && process.platform === 'win32') {
      const page = 'http://127.0.0.1:' + port + (check ? '/tests/smoke.html' : '/')
      execFile('rundll32.exe', ['url.dll,FileProtocolHandler', page], { windowsHide:true }, error => {
        if (error) console.log('請手動開啟上方電腦網址。')
      })
    }
  })
  server.listen(dynamic ? 0 : check ? 4174 : 4173, host)
}
