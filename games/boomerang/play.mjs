// 只提供這個遊戲的建置結果，不將開發伺服器或原始碼分享至區網。
import { build } from 'vite'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const lan = args.includes('--lan'), write = args.includes('--build'), check = args.includes('--check')
if (args.length > 1 || (args.length && !lan && !write && !check)) {
  throw Error('請使用 node games/boomerang/play.mjs [--build | --lan | --check]')
}
const root = fileURLToPath(new URL('./', import.meta.url))
const input = [root + 'index.html']
if (check) input.push(root + 'tests/smoke.html')
const output = await build({
  root, configFile: false, envFile: false, publicDir: false, base: './',
  build: { write, assetsInlineLimit: 0, rollupOptions: { input } },
})
if (!write) {
  const files = new Map(output.output.map(item => ['/' + item.fileName, item]))
  const types = { js: 'text/javascript', css: 'text/css', html: 'text/html', svg: 'image/svg+xml' }
  const server = createServer((req, res) => {
    const path = req.url.split('?')[0]
    const file = files.get(path === '/' ? '/index.html' : path)
    if (!file || !['GET', 'HEAD'].includes(req.method)) { res.writeHead(404).end(); return }
    res.writeHead(200, { 'Content-Type': types[file.fileName.split('.').pop()] + '; charset=utf-8',
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
    res.end(file.type === 'chunk' ? file.code : file.source)
  })
  server.listen(check ? 4174 : 4173, lan ? '0.0.0.0' : '127.0.0.1', () => {
    console.log(check ? '瀏覽器測試 http://127.0.0.1:4174/tests/smoke.html' : '電腦 http://127.0.0.1:4173/')
    if (lan) {
      for (const nic of Object.values(networkInterfaces()).flat()) {
        if (nic?.family === 'IPv4' && !nic.internal) console.log('可信區網 http://' + nic.address + ':4173/')
      }
    }
    console.log('按 Ctrl+C 結束')
  })
}
