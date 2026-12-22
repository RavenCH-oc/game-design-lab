// 僅寫入固定種子陪練資料，不讀取網頁局面。
import { mkdirSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { baseline, canStart, createBot, createState, gameInfo, limit, player, replay, settings, step, view } from './index.ts'

const group = process.argv[2]
if (!['base', 'trial1', 'holdout'].includes(group)) throw Error('請指定組別')
const hold = group === 'holdout'
const brakeCheck = group !== 'base'
const dir = new URL('./results/' + group + '/', import.meta.url)
mkdirSync(dir, { recursive: true })
const seen = new Set(), rows = []
const start = performance.now()
function save(file, value) {
  writeFileSync(new URL(file, dir), JSON.stringify(value) + '\n')
}
function play(seed, swap) {
  const seeds = [seed, seed ^ 0x5ad15ea]
  if (swap) seeds.reverse()
  let state = createState(seed)
  const bots = { A: createBot(seeds[0], 'sparring', brakeCheck), B: createBot(seeds[1], 'sparring', brakeCheck) }
  const frames = [], events = [], counts = {}
  let illegal = 0
  while (!state.result && state.tick < limit) {
    const input = {}
    for (const id of ['A', 'B']) {
      input[id] = bots[id](view(state, id))
      const command = input[id].action
      if (command && !canStart(player(state, id), command.kind)) illegal++
    }
    const next = step(state, input)
    frames.push(next.frame)
    events.push(next.events)
    for (const e of next.events) {
      const name = e.type === 'action' ? e.kind : e.type
      counts[name] = (counts[name] ?? 0) + 1
    }
    state = next.state
  }
  const record = { version: gameInfo.version, seed, start: 'duel', frames }
  const check = replay(JSON.parse(JSON.stringify(record)))
  const mismatch = !isDeepStrictEqual(check, { state, events })
  const cause = state.result?.reason ?? 'missing'
  const sample = rows.length < 2 || !seen.has(cause) || mismatch
  seen.add(cause)
  const file = sample ? seed + '-' + swap + '.json' : undefined
  if (file) {
    const changes = frames.flatMap((f, i) => !i || !isDeepStrictEqual(f, frames[i - 1]) ? [[i, f]] : [])
    save(file, { version: gameInfo.version, seed, start: 'duel', ticks: state.tick, changes, result: state.result })
  }
  rows.push({ seed, swap, seeds, ticks: state.tick, result: state.result, counts, illegal, mismatch, file })
}
for (let i = 0; i < (hold ? 50 : 12); i++) {
  const seed = (hold ? 800003 : 17021) + i * 7919
  play(seed, 0)
  play(seed, 1)
}
const ticks = rows.map(r => r.ticks).sort((a, b) => a - b)
const causes = {}, deaths = {}
for (const r of rows) {
  const reason = r.result?.reason ?? 'missing'
  causes[reason] = (causes[reason] ?? 0) + 1
  for (const d of r.result?.deaths ?? []) deaths[d.cause] = (deaths[d.cause] ?? 0) + 1
}
const n = rows.length
const summary = { n, terminal: rows.filter(r => r.result).length, causes, deaths,
  seconds: { min: ticks[0] / 60, median: (ticks[n / 2 - 1] + ticks[n / 2]) / 120,
    mean: ticks.reduce((a, b) => a + b, 0) / n / 60, max: ticks.at(-1) / 60 },
  illegal: rows.reduce((sum, r) => sum + r.illegal, 0), mismatch: rows.filter(r => r.mismatch).length }
save('summary.json', { gameInfo, settings, baseline: { ...baseline, brakeCheck }, summary })
writeFileSync(new URL('matches.jsonl', dir), rows.map(r => JSON.stringify(r)).join('\n') + '\n')
console.log(summary, '耗時（秒）', (performance.now() - start) / 1000)
if (summary.mismatch || summary.illegal || summary.terminal !== n) process.exitCode = 1
