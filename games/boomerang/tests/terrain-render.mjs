// 將合成檢查打包在記憶體中，只開放本機兩個固定 URL。關閉瀏覽器後即停止服務。
import { once } from 'node:events'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { writeFile } from 'node:fs/promises'
import { build } from 'vite'
import { runBrowser } from './chromium.mjs'
import { terrainVersion } from '../core/terrain.ts'

const {output} = await build({
  root:fileURLToPath(new URL('../',import.meta.url)),configFile:false,envFile:false,publicDir:false,
  logLevel:'error',build:{write:false,rollupOptions:{
    input:fileURLToPath(new URL('terrain-render-scenes.mjs',import.meta.url)),
  }},
})
const server=createServer((req,res)=>{
  if (req.url==='/') res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(
    '<!doctype html><body style="margin:0"><script type="module" src="/scene.js"></script>')
  else if (req.url==='/scene.js') res.writeHead(200,{'Content-Type':'text/javascript'}).end(output[0].code)
  else res.writeHead(404).end()
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
try {
  await runBrowser(false,async({page})=>{
    const tab=await page('/',960,600)
    try {
      await tab.wait('typeof window.render==="function"','合成畫面')
      const samples=[]
      for (const [w,h] of [[960,600],[360,740],[800,360]]) {
        await tab.resize(w,h)
        for (const detail of ['high','low','2d']) {
          const rows = await tab.evaluate('window.render('+w+','+h+',"'+detail+'")')
          samples.push({w,h,detail,rows})
          const count = name => rows.reduce((sum,row)=>sum+row[name],0)
          console.log(w+'×'+h,detail,rows.length+' 幀',{走地:count('walk'),預警:count('alert'),場外與坑:count('void')})
        }
      }
      if (process.argv.includes('--write')) {
        const graphic = await tab.evaluate('window.image()')
        await writeFile(new URL('../trials/terrain/render.webp',import.meta.url),Buffer.from(graphic,'base64'))
        const data=JSON.stringify({version:terrainVersion,samples}).replaceAll('{"w":','\n{"w":')
        await writeFile(new URL('../trials/terrain/render.json',import.meta.url),data+'\n')
      }
    } finally { await tab.close() }
  },{staticPort:server.address().port})
} finally {
  server.close()
  server.closeAllConnections()
  await once(server,'close')
}
