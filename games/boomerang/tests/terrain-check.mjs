// 從庫根依序驗證，不重寫資料，也不啟動常駐服務。歷史比對需要完整的起點 Git 物件。
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const tests = [
  ['terrain-parity.mjs'],
  ['terrain-survey.ts','--check'],
  ['terrain-physics.ts','--check'],
  ['terrain-distance.ts','--check'],
  ['terrain-skills.ts','--check'],
  ['terrain-battles-spawn.ts','--check'],
  ['terrain-battles-spawn.ts','--gates','--check'],
  ...['pilot','explore','hold'].map(group=>['terrain-battles.ts',group,'--check']),
]
if (process.argv.includes('--browser')) tests.push(['terrain-render.mjs'],['browser-terrain.mjs'])
for (const [name,...args] of tests) {
  const start = performance.now()
  console.log('▶',name,...args)
  const result = spawnSync(process.execPath,[fileURLToPath(new URL(name,import.meta.url)),...args],{
    stdio:'inherit',windowsHide:true,cwd:new URL('../../../',import.meta.url),
  })
  if (result.error) throw result.error
  if (result.status!==0) throw Error(name+' 驗證失敗')
  console.log('✓',name,...args,Math.round(performance.now()-start)+' ms')
}
console.log('戰術地形完成 '+tests.length+' 組檢查')
