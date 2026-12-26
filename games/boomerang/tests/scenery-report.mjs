import { readFile } from 'node:fs/promises'

const path = process.argv[2] ?? new URL('../trials/scenery/build/profile.json', import.meta.url)
const { version, results, names, updates } = JSON.parse(await readFile(path, 'utf8'))
if (version !== 1) throw Error('無法解讀這份場景量測')
function range(values) {
  return Math.min(...values) + '–' + Math.max(...values)
}
function describe(values) {
  const sorted = [...values].sort((a, b) => a - b)
  return [.5, .95].map(q => Number(sorted[Math.ceil(q * sorted.length) - 1].toFixed(2))).join('/')
}
console.log('條件 | 建模含初始更新 ms | 首幀繪製 ms | 建模至首幀 ms | ' + updates + ' 次更新 ms | 持續繪製 ms | 預警 ms | 塌陷 ms | 平時／瞬間呼叫 | 平時／瞬間三角形 | 殘留')
for (const { quality, w, h, runs } of results) {
  const frames = runs.flatMap(r => r.frames)
  const select = pattern => frames.filter((_, i) => pattern.test(names[i % names.length]))
  const steady = select(/^steady/), first = select(/^first/)
  const change = select(/^(warning|drop)/)
  const total = f => f[0] + f[1] + f[2]
  const render = f => f[1] + f[2]
  const spread = column => range(steady.map(f => f[column])) + '／' + range(change.map(f => f[column]))
  console.log([
    quality + ' ' + w + '×' + h,
    describe(runs.map(r => r.createMs + r.frames[0][0])), describe(first.map(render)),
    describe(runs.map(r => r.createMs + total(r.frames[0]))),
    describe(runs.map(r => r.frames[1][0])), describe(steady.map(render)),
    describe(select(/^warning/).map(total)), describe(select(/^drop/).map(total)),
    spread(3), spread(4), Math.max(...runs.flatMap(r => r.delta.map(Math.abs))),
  ].join(' | '))
}
console.log('各圖首幀模型位元組／地板像素／繪製呼叫／三角形')
for (const { quality, portrait, runs } of results) {
  if (portrait) continue
  for (const { id, model, frames, round } of runs) {
    if (round === 1) console.log(quality, id, model.bytes, model.pixels, frames[0][3], frames[0][4])
  }
}
console.log('首段預警、後三段預警及塌陷更新，每欄為中位數與 P95，單位 ms')
for (const { quality, w, h, runs } of results) {
  const times = pattern => runs.flatMap(r => r.frames.filter((_, i) => pattern.test(names[i])).map(f => f[0] + f[1] + f[2]))
  const drops = runs.flatMap(r => r.frames.filter((_, i) => names[i].startsWith('drop')).map(f => f[0]))
  console.log(quality, w + '×' + h, describe(times(/^warning1$/)), describe(times(/^warning[234]$/)), describe(drops))
}
const pixels = results.flatMap(r => r.runs).map(r => r.model.rgbaError).filter(Boolean)
if (pixels.length) {
  console.log('地表 RGBA 通道數', pixels.reduce((n, e) => n + e.samples, 0))
  console.log('誤差絕對值總和', pixels.reduce((n, e) => n + e.total, 0), '最大通道差', Math.max(...pixels.map(e => e.peak)))
}
