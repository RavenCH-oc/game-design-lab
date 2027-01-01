import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const run = (...args: string[]) => execFileSync(process.execPath, ['replay.mjs', ...args], {
  cwd, encoding: 'utf8', windowsHide: true, timeout: 15000,
})

it('命令列重播完整逐刻與壓縮資料，涵蓋三份網路軌跡、地圖、AI 及歷史樣本', () => {
  const folders = [
    'results/base','results/trial1','results/holdout','trials/island-2/explore','trials/island-2/validation',
    'trials/ai/data/mix-replays','trials/ai/data/validate-replays','trials/ai/replays','trials/maps/replays','trials/arena',
  ]
  const files = folders.flatMap(folder => readdirSync(new URL('../' + folder + '/',import.meta.url))
    .map(file => folder + '/' + file).filter(path => /(-[01]|replay.*)\.json$/.test(path)))
  expect(files.length).toBeGreaterThanOrEqual(45)
  const output = run(...files)
  expect(output.match(/^\d+ /gm)).toHaveLength(files.length)
}, 20000)

it('命令列詳細模式還原先投鏢、再踢中但同刻被斬的先後', () => {
  const output = run('--events','trials/arena/replay-kick.json')
  expect(output).toMatch(/第 1 刻 .*"throw".*\r?\n第 9 刻 .*"launch"/)
  expect(output).toMatch(/第 51 刻 .*"kick".*"slash".*"push".*"death".*"end".*"winner":"B"/)
})
