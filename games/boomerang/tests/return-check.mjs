// 命中返程與兩張新圖的補充檢查。和 terrain-check.mjs 分開，舊圖的門檻與證據各自保留。
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const tests = [
  ['terrain-parity.mjs','--include-terrain'],
  ['return-combat-parity.mjs'],
  ['return-combat.ts','--check'],
  ['sky-survey.ts','--check'],
  ['terrain-physics.ts','--new','--check'],
  ['return-distance.ts','--check'],
  ['return-shore.ts','--check'],
  ['return-pursuit.ts','--check'],
  ...['pilot','explore','hold'].map(group=>['return-battles.ts',group,'--check']),
]
if (process.argv.includes('--browser')) tests.push(['browser-return.mjs'])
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
console.log('命中返程與跨島完成 '+tests.length+' 組檢查')
