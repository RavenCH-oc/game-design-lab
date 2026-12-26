// 單次產生渲染對照。測試伺服器只監聽本機，結束即關閉。
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { build } from 'vite'
import { mapIds } from '../core/maps.ts'

const game = fileURLToPath(new URL('../', import.meta.url))
const target = join(game, 'trials/scenery/build')
const browser = [
  join(process.env.ProgramFiles ?? '', 'Google/Chrome/Application/chrome.exe'),
  join(process.env['ProgramFiles(x86)'] ?? '', 'Microsoft/Edge/Application/msedge.exe'),
  '/usr/bin/google-chrome', '/usr/bin/chromium',
].find(existsSync)
if (!browser) throw Error('本機需要 Chrome 或 Edge')
const sizes = { overview: [1600, 1350], stages: [1800, 1700], portrait: [1800, 1480], battle: [1600, 1350], phone: [360, 740] }
for (const mode of ['profile', 'profile-flat', 'profile-unpack', 'profile-canvas', 'profile-solid', 'profile-cpu', 'profile-check']) {
  sizes[mode] = [0, 0]
}
for (const id of mapIds) sizes[id] = [1280, 720]
const modes = process.argv.length > 2 ? process.argv.slice(2) : ['overview', 'stages', 'portrait', 'battle']
if (modes.some(mode => !Object.hasOwn(sizes, mode))) throw Error('未支援的場景檢視')
const scripts = new Map()
for (const entry of new Set(modes.map(mode => mode.startsWith('profile') ? 'profile' : 'render'))) {
  const { output } = await build({
    root: game, configFile: false, envFile: false, publicDir: false, logLevel: 'error',
    resolve: entry === 'profile' ? { alias: [{ find: /^\.\/texture\.mjs$/, replacement: join(game, 'tests/scenery-codec.mjs') }] } : {},
    build: { write: false, rollupOptions: { input: join(game, 'tests/scenery-' + entry + '.mjs') } },
  })
  scripts.set('/' + entry + '.js', output[0].code)
}
const server = createServer((req, res) => {
  if (scripts.has(req.url)) res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(scripts.get(req.url))
  else if (req.url.startsWith('/?mode=')) {
    const entry = req.url.startsWith('/?mode=profile') ? 'profile' : 'render'
    res.writeHead(200, { 'Content-Type': 'text/html' }).end(
      '<!doctype html><head><title></title></head><body style="margin:0"><script>onerror=m=>document.title=m</script><script type="module" src="/' + entry + '.js"></script>')
  } else res.writeHead(404).end()
})
await mkdir(target, { recursive: true })
const temp = await realpath(tmpdir())
const work = await mkdtemp(join(temp, 'boomerang-scenery-'))
try {
  await new Promise((resolve, reject) => server.once('error', reject).listen(4186, '127.0.0.1', resolve))
  for (const mode of modes) {
    const [w, h] = sizes[mode]
    const { stdout } = await promisify(execFile)(browser, [
      '--headless', '--no-first-run', '--disable-background-networking', '--disable-extensions',
      '--disable-component-update', '--no-default-browser-check', '--force-device-scale-factor=1',
      '--hide-scrollbars', '--user-data-dir=' + join(work, 'profile'), '--dump-dom',
      'http://127.0.0.1:4186/?mode=' + mode + '&w=' + w + '&h=' + h,
    ], { windowsHide: true, timeout: mode.startsWith('profile') ? 120000 : 45000, maxBuffer: 8 * 1024 * 1024 })
    const data = stdout.match(/<title>(.+?)<\/title>/)?.[1]
    if (!data?.startsWith('[')) throw Error('瀏覽器未產生渲染資料 ' + stdout.slice(0, 600))
    const stats = JSON.parse(data)
    console.log(mode, JSON.stringify(stats))
    if (mode.startsWith('profile')) {
      const record = JSON.parse(stdout.match(/<body[^>]*>(\{.+?\})<\/body>/)?.[1])
      const rows = JSON.stringify(record).replaceAll('{"quality":', '\n{"quality":').replaceAll('{"id":', '\n{"id":')
      await writeFile(join(target, mode + '.json'), rows + '\n')
      continue
    }
    const image = stdout.match(/data:image\/webp;base64,([a-zA-Z0-9+/=]+)/)?.[1]
    if (!image) throw Error('瀏覽器未產生影像')
    await writeFile(join(target, mode + '.webp'), Buffer.from(image, 'base64'))
  }
} finally {
  server.close()
  if (await realpath(work) === work && dirname(work) === temp && work.startsWith(join(temp, 'boomerang-scenery-'))) {
    await rm(work, { recursive: true, force: true, maxRetries: 4 })
  }
}
