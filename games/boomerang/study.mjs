// 只用固定種子及公開視野，不接觸瀏覽器。重跑輸出寫入 dist，不覆蓋任何已存資料。
import { mkdirSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { baseline, brakes, canStart, createBot, gameInfo, island2Version, legacyPickup, legacyVersion, limit,
  player, recordReplay, replay, settings, step, view } from './index.ts'

const group = process.argv[2]
const prior = ['base', 'trial1', 'holdout'].includes(group)
// 此腳本只重現已保存的兩代研究，不隨試玩預設更新。
const defaultBrake = prior ? 'A48' : 'B90'
if (!prior && !['explore', 'validation'].includes(group)) throw Error('請指定研究組別')
const hold = group === 'holdout'
const seeds = prior ? Array.from({ length: hold ? 50 : 12 }, (_, i) => (hold ? 800003 : 17021) + 7919 * i)
  : group === 'explore' ? [220011, 227930, 235849] : [910003, 917922, 925841, 933760, 941679]
const brakeCheck = group !== 'base'
const rules = prior ? [legacyVersion] : [legacyVersion, ...Object.keys(brakes)]
const opponents = prior ? ['sparring'] : ['sparring', 'fixed']
const dir = new URL('./dist/study/' + group + '/', import.meta.url)
mkdirSync(dir, { recursive: true })
const seen = new Set(), rows = []
const start = performance.now()
function save(file, value) {
  writeFileSync(new URL(file, dir), JSON.stringify(value) + '\n')
}
function play(seed, swap, opponent, rule) {
  const strategies = [seed, seed ^ 0x5ad15ea]
  const modes = ['sparring', opponent]
  if (swap) { strategies.reverse(); modes.reverse() }
  let state = rule === legacyVersion ? replay({ version: legacyVersion, seed, start: 'duel', frames: [] }).state
    : replay({ version: island2Version, brake: rule, seed, start: 'duel', frames: [] }).state
  const bots = { A: createBot(strategies[0], modes[0], brakeCheck), B: createBot(strategies[1], modes[1], brakeCheck) }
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
      if (e.fallKind) counts[e.fallKind + 'Fall'] = (counts[e.fallKind + 'Fall'] ?? 0) + 1
    }
    state = next.state
  }
  const record = recordReplay(state, frames)
  const check = replay(JSON.parse(JSON.stringify(record)))
  const mismatch = !isDeepStrictEqual(check, { state, events })
  const cause = state.result?.reason ?? 'missing'
  const sample = prior ? rows.length < 2 || !seen.has(cause) :
    (seed === seeds[0] && rule === defaultBrake && opponent === 'sparring') ||
    (counts.shore && !seen.has('shore')) || (state.result?.deaths.some(d => d.cause === 'fall') && !seen.has('fall'))
  seen.add(cause)
  if (counts.shore) seen.add('shore')
  if (state.result?.deaths.some(d => d.cause === 'fall')) seen.add('fall')
  const file = sample || mismatch || illegal ? (prior ? '' : rule + '-' + opponent + '-') + seed + '-' + swap + '.json' : undefined
  if (file) {
    const { frames: inputs, ...header } = record
    const changes = inputs.flatMap((f, i) => !i || !isDeepStrictEqual(f, inputs[i - 1]) ? [[i, f]] : [])
    save(file, { ...header, ticks: state.tick, changes, result: state.result })
  }
  const detail = prior ? {} : { rule, version: state.version, brake: state.brake, opponent, modes }
  rows.push({ ...detail, seed, swap, seeds: strategies, ticks: state.tick, result: state.result, counts, illegal, mismatch, file })
}

for (const seed of seeds) for (const opponent of opponents) for (const swap of [0, 1]) for (const rule of rules) {
  if (performance.now() - start >= 30 * 60 * 1000) throw Error('模擬時間已到')
  play(seed, swap, opponent, rule)
}

function summarize(matches) {
  const ticks = matches.map(r => r.ticks).sort((a, b) => a - b)
  const causes = {}, deaths = {}, totals = {}
  for (const r of matches) {
    const reason = r.result?.reason ?? 'missing'
    causes[reason] = (causes[reason] ?? 0) + 1
    for (const d of r.result?.deaths ?? []) deaths[d.cause] = (deaths[d.cause] ?? 0) + 1
    for (const [k, n] of Object.entries(r.counts)) totals[k] = (totals[k] ?? 0) + n
  }
  const n = matches.length, hz = gameInfo.hz
  return { n, terminal: matches.filter(r => r.result).length, causes, deaths,
    seconds: { min: ticks[0] / hz, median: (ticks[n / 2 - 1] + ticks[n / 2]) / 2 / hz,
      mean: ticks.reduce((a, b) => a + b, 0) / n / hz, max: ticks.at(-1) / hz },
    illegal: matches.reduce((sum, r) => sum + r.illegal, 0), mismatch: matches.filter(r => r.mismatch).length,
    ...(prior ? {} : { totals }) }
}
const summary = summarize(rows)
const conditions = prior ? [] : rules.flatMap(rule => opponents.map(opponent => ({ rule, opponent,
  ...summarize(rows.filter(r => r.rule === rule && r.opponent === opponent)) })))
const { groundPickup, shoreReach, ...shared } = settings
const config = {
  gameInfo: { ...gameInfo, version: prior ? legacyVersion : island2Version },
  settings: { ...shared, brake: brakes[defaultBrake], pickup: legacyPickup },
  ...(prior ? {} : { brakes, defaultBrake, seeds, conditions }),
}
save('summary.json', { ...config, baseline: { ...baseline, brakeCheck }, summary })
writeFileSync(new URL('matches.jsonl', dir), rows.map(r => JSON.stringify(r)).join('\n') + '\n')
console.log(summary, '耗時（秒）', (performance.now() - start) / 1000)
if (summary.mismatch || summary.illegal || summary.terminal !== rows.length) process.exitCode = 1
