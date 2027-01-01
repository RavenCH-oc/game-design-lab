import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { baseline, createBot, type Mode } from '../bot.ts'
import { profiles } from '../ai/profiles.ts'
import { arenaVersion } from '../core/config.ts'
import { seriesVersion } from '../core/series.ts'
import { createSeries, createState, createTerrain, replay, replayTimeline, snapshot, step } from '../core/engine.ts'
import { getMap, type FieldId } from '../core/maps.ts'
import { isTerrainId, terrainIds, terrainVersion } from '../core/terrain.ts'
import type { Frame, Replay, State } from '../core/types.ts'
import { expand } from '../record.ts'
import { mixed, roster, simulate, verify } from './maps-roster.ts'
import { observe, type Heat } from './terrain-battles-observe.ts'
import { plot, type Panel } from './terrain-battles-plot.ts'
import { csv, distribution, paired, quantile } from './terrain-battles-table.ts'

const plans = {
  pilot:   { base: 197300000, strategy: 0x51fb2349, pairs: 1, quartets: 1 },
  explore: { base: 239700000, strategy: 0xaca63805, pairs: 3, quartets: 2 },
  hold:    { base: 493600000, strategy: 0x3615c2d9, pairs: 12, quartets: 6 },
}
const suite = process.argv[2] as keyof typeof plans
if (!Object.hasOwn(plans, suite)) throw Error('請選 pilot、explore 或 hold')
const plan = plans[suite], args = process.argv.slice(3)
const trace = args[0] === '--trace', check = args.includes('--check'), save = args.includes('--write')
if (trace ? args.length !== 4 || check || save : args.length > +(check || save)) {
  throw Error('請選 --write、--check 或 --trace <mapId> <seed> <rotation>')
}
const root = new URL('../trials/terrain/battles/' + suite + '/', import.meta.url)
const fields: FieldId[] = suite === 'pilot' ? ['harbor-1'] : ['harbor-1', 'grove-1', 'aurora-1', ...terrainIds]
const groups: Mode[][] = [['normal','normal'], ['master','master'], ['easy','normal'], ['hard','master'],
  ['sparring','hard'], ['normal','normal','normal','normal'], ['master','master','master','master'], mixed(0)]
const started = performance.now()
if (save) mkdirSync(new URL('replays/', root), { recursive: true })

function file(name: string, data: string) {
  const path = new URL(name, root)
  if (check) assert.ok(readFileSync(path, 'utf8').replaceAll('\r\n','\n') === data, name + ' 與重跑結果不同')
  if (save) writeFileSync(path, data)
}

const timings = new Map<Mode, number[]>()
function timedBot(seed: number, mode: Mode) {
  const act = createBot(seed, mode)
  if (!timings.has(mode)) timings.set(mode, [])
  const times = timings.get(mode)!
  return (sight: Parameters<typeof act>[0]) => {
    const t = performance.now()
    const action = act(sight)
    times.push(performance.now() - t)
    return action
  }
}

function match(id: FieldId, group: number, n: number, rotation: number, heat: Heat) {
  const series = group * 100 + n, seed = plan.base + series
  const setup = roster(plan.strategy, group === 7 ? mixed(n) : groups[group]!, series, rotation)
  const seats = setup.length === 2 ? 2 : 4
  const start = isTerrainId(id) ? createTerrain(seed,id,seats) :
    seats === 2 ? createSeries(seed,'duel',id,'S2') : createState(seed,'duel','C150',id,4)
  assert.equal(start.series, seats === 2 ? 'S2' : undefined)
  assert.equal(start.trial?.radius, seats === 2 ? 0.58 : undefined)
  assert.equal(start.trial?.tactics, seats === 2 ? 'original' : undefined)
  const states: State[] = []
  const run = simulate(start, setup, s => states.push(s), timedBot)
  states.push(run.state)
  const { frames, ...header } = verify(run)
  const changes: [number, Frame][] = []
  let previous = ''
  for (const [i, frame] of frames.entries()) {
    const key = JSON.stringify(frame)
    if (previous !== key) changes.push([i, frame])
    previous = key
  }
  const record = { ...header, ticks: run.state.tick, result: run.result, changes }
  const reduced = expand(JSON.parse(JSON.stringify(record)))
  assert.equal(JSON.stringify(reduced.frames), JSON.stringify(frames))
  const restored = replay(reduced)
  assert.equal(JSON.stringify(restored.state), JSON.stringify(run.state))
  assert.equal(JSON.stringify(restored.events), JSON.stringify(run.history))
  const saved: Replay = JSON.parse(JSON.stringify({ ...header, frames }))
  const full = replayTimeline(saved)
  const compact = replayTimeline(reduced)
  assert.equal(full.length, states.length)
  assert.equal(compact.length, states.length)
  for (const [i, s] of states.entries()) {
    const expected = JSON.stringify({ view: snapshot(s), events: run.history[i-1] ?? [] })
    assert.equal(JSON.stringify(full[i]), expected)
    assert.equal(JSON.stringify(compact[i]), expected)
  }
  // 公開時間軸刻意不含待發命令和衝刺路徑。核對時再各從序列化後的表頭建局，
  // 用兩份讀回的動作各自重算，逐刻比對連同 pending、paths 在內的內部狀態。
  if (check && isTerrainId(id)) for (const input of [saved,reduced]) {
    assert.ok(input.version === terrainVersion)
    let current = createTerrain(input.seed,input.mapId,input.seats)
    assert.equal(JSON.stringify(current),JSON.stringify(states[0]))
    for (const [i,frame] of input.frames.entries()) {
      const next = step(current,frame)
      assert.equal(JSON.stringify(next.state),JSON.stringify(states[i+1]))
      assert.equal(JSON.stringify(next.events),JSON.stringify(run.history[i]))
      assert.equal(JSON.stringify(next.frame),JSON.stringify(frames[i]))
      current = next.state
    }
  }
  if (trace) for (const point of full) console.log(JSON.stringify(point))
  const row = { id, seats, group, mix: group === 2 || group === 3 || group === 4 || group === 7 ? 'mixed' : 'same',
    seed, rotation, modes: setup.map(p => p.mode).join('|'), strategies: setup.map(p => p.strategy).join('|'),
    ...observe(states,run.history,frames,heat) }
  return { row, record, states }
}

export type Row = ReturnType<typeof match>['row']
const rows: Row[] = [], panels: Panel[] = [], samples: Record<string,string> = {}
const costs: { id:FieldId, seats:number, ticks:number, matches:number, seconds:number }[] = []
for (const id of fields) for (const count of [2,4] as const) {
  const map = getMap(id)
  if ('seats' in map && !map.seats.includes(count)) continue
  const heat: Heat = new Map()
  const offset = rows.length, begun = performance.now()
  let first: State[] = []
  for (const [group,modes] of groups.entries()) if (modes.length === count) {
    for (let n = 0; n < (count === 2 ? plan.pairs : plan.quartets); n++) for (let k = 0; k < count; k++) {
      if (trace && (args[1] !== id || +args[2]! !== plan.base + 100 * group + n || +args[3]! !== k)) continue
      const { row, record, states } = match(id,group,n,k,heat)
      if (!first.length) first = states
      rows.push(row)
      if (!isTerrainId(id)) continue
      const rush = id === 'outpost-1' && group === 6 && row.ticks <= 120 &&
        row.slash === row.deaths.split('|').length && 'rush'
      const keys = suite === 'explore' ? [rush, id === 'bridges-1' && row.body && 'body'] :
        [rush, id + '-' + count, row.kick && 'kick', row.body && 'body', row.free && 'free',
        (row.walk + row.dash > row.free) && 'fall',
        row.beforeAttack && 'early', row.longestGap >= 300 && 'quiet', row.reason === 'time' && 'timeout',
        row.reason === 'double' && (count === 2 ? 'double' : 'wipe'), row.comeback && 'comeback',
        row.dashOverPit && 'over', row.crossed && 'cross', row.back && 'return', row.outer && 'outside']
      let path = ''
      for (const key of keys) if (key && !samples[key]) {
        if (!path) {
          path = `replays/${id}-${row.seed}-${k}.json`
          file(path, JSON.stringify(record) + '\n')
        }
        samples[key] = path
      }
    }
  }
  if (!trace) {
    const matches = rows.length - offset
    assert.equal(matches, count === 2 ? 10 * plan.pairs : 12 * plan.quartets)
    panels.push({ id, seats: count, heat, first, matches })
    costs.push({ id, seats:count, ticks:rows.slice(offset).reduce((n,r) => n+r.ticks,0),
      matches, seconds:+((performance.now()-begun)/1000).toFixed(3) })
    console.log(`${map.name} ${count} 人共 ${matches} 局，累計 ${((performance.now()-started)/1000).toFixed(2)} 秒`)
    assert.ok(performance.now() - started < 15 * 60_000, '本輪成本超出上限')
  }
}

if (trace) assert.equal(rows.length, 1, '請指定逐局表中的場地、遊戲種子及輪席')
else {
  const total = rows.reduce((sum,r) => sum + r.ticks,0)
  const summaries = distribution(rows)
  file('rows.csv',csv(rows))
  file('summary.csv',csv(summaries))
  if (suite !== 'pilot') file('paired.csv',csv(paired(rows)))
  if (suite === 'hold') {
    for (const count of [2,4]) file(`heat-${count}.svg`,plot(panels.filter(p => p.seats === count)))
  }
  const grid = panels.map(p => ({ id:p.id, seats:p.seats, matches:p.matches, cells:[...p.heat] }))
  file('heat.json',JSON.stringify(grid) + '\n')
  const settings = { suite, plan, groups, samples, matches:rows.length, ticks:total, illegal:0, mismatches:0,
    versions: { arenaVersion,seriesVersion,terrainVersion }, brake:'C150', duel: 'S2', baseline, profiles,
    rotations:Array.from({length:plan.quartets},(_,n) => mixed(n)),
    maps:fields.map(id => {
      const map = getMap(id)
      if (!('walls' in map)) return map
      // 比對核心資料。畫面文字的修訂不影響重播。
      const { hint, ...layout } = map
      return layout
    }) }
  file('settings.json',JSON.stringify(settings,null,2) + '\n')
  const decisions = [...timings].map(([mode,values]) => ({
    mode, calls: values.length, p95ms: Number(quantile(values,0.95)!.toFixed(5)),
  }))
  const cost = { node: process.version, seconds: +((performance.now()-started)/1000).toFixed(3),
    matches: rows.length, ticks: total, peakMiB: +(process.resourceUsage().maxRSS/1024).toFixed(2), decisions, costs }
  if (save) file('cost.json',JSON.stringify(cost,null,2) + '\n')
  console.log(cost)
  console.table(summaries.filter(r => r.subset === 'all').map(r => ({ id:r.id, seats:r.seats, n:r.n,
    p50:r.p50, allActed:r.allActed, out:r.out, back:r.back, slash:r.slash, kick:r.kick, quiet:r.quiet,
    before:r.beforeAttack, early:r.early, free:r.free, time:r.time })))
  if (check) console.log(suite + ' 逐局、彙總、座標、版本與代表回放重現通過')
}
