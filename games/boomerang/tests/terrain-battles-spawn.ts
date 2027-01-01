import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { hold } from '../core/actions.ts'
import { settings } from '../core/config.ts'
import { createTerrain, step } from '../core/engine.ts'
import { add, bounds, clearance, crossesVoid, preview, scale, unit, wall } from '../core/geometry.ts'
import { getTerrain } from '../core/maps.ts'
import { canStand } from '../core/recovery.ts'
import type { TerrainId } from '../core/terrain.ts'
import type { State } from '../core/types.ts'
import { mixed, roster, simulate } from './maps-roster.ts'
import { observe } from './terrain-battles-observe.ts'
import { csv, distribution } from './terrain-battles-table.ts'

const gates = process.argv.includes('--gates')
const terrainIds: TerrainId[] = gates ? ['outpost-1'] : ['castle-1','bridges-1','altar-1']
const original = { base: [6.5,4], vertical: [6.5,4.8], horizontal: [5.55,4], both: [5.55,4.8] } as const
const variants = { ...original, y52:[6.5,5.2], xy52:[5.55,5.2], y57:[6.5,5.7], xy57:[5.55,5.7] } as const
type Variant = keyof typeof variants
const chosen = gates ? variants : original
const root = new URL('../trials/terrain/battles/' + (gates ? 'spawn-gates/' : 'spawn/'), import.meta.url)
const check = process.argv.includes('--check'), save = process.argv.includes('--write') && !check
const started = performance.now()
if (save) mkdirSync(root,{recursive:true})
function file(name: string, data: string) {
  const path = new URL(name,root)
  if (check) assert.ok(readFileSync(path,'utf8').replaceAll('\r\n','\n') === data, name + ' 重跑結果不同')
  if (save) writeFileSync(path,data)
}

// 保留地形資料和四席狀態結構，覆寫開場位置、朝向及持有者的鏢。禁用標準出生的回放入口。
function initial(id: TerrainId, variant: Variant, seed: number) {
  const s = createTerrain(seed,id,4)
  const [x,y] = variants[variant]
  for (const p of s.players) {
    p.pos = { x: p.id === 'A' || p.id === 'C' ? -x : x, y: p.id === 'A' || p.id === 'D' ? -y : y }
    p.face = unit(scale(p.pos,-1))
    hold(p)
  }
  return s
}

function freedom(id: TerrainId, variant: Variant) {
  const b = bounds(0,id)
  assert.ok(gates ? b.x === 10 && b.y === 7 : b.x === 9 && b.y === 6)
  return initial(id,variant,239700500).players.map(p => {
    const { x,y } = p.pos
    let straight = 0, safe = 0, fix = 0
    for (let k = 0; k < 24; k++) {
      const angle = k*Math.PI/12, dir = { x: Math.cos(angle), y: Math.sin(angle) }
      const dx = scale(dir,1.5)
      if (!crossesVoid(p.pos,add(p.pos,dx),b,id) && wall(p.pos,dx,settings.radius,id).time === Infinity) straight++
      const { how } = preview(p.pos,dir,0,id)
      safe += +(how === 'safe')
      fix += +(how === 'fix')
    }
    return { id, variant, seat:p.id, x,y, valid:+canStand(p.pos,b,id),
      margin:+clearance(p.pos,b).toFixed(5), straight,safe,fix }
  })
}

function run(id: TerrainId, variant: Variant, group: number, n: number, rotation: number) {
  const series = 100 * group + n, seed = 239700000 + series
  const setup = roster(0xaca63805, group === 7 ? mixed(n) : Array(4).fill(group === 5 ? 'normal' : 'master'),series,rotation)
  const states: State[] = []
  const battle = simulate(initial(id,variant,seed),setup,s => states.push(s))
  states.push(battle.state)
  let reconstructed = initial(id,variant,seed)
  for (const [i,frame] of battle.frames.entries()) {
    const next = step(reconstructed,JSON.parse(JSON.stringify(frame)))
    assert.equal(JSON.stringify(next.state),JSON.stringify(states[i+1]))
    assert.equal(JSON.stringify(next.events),JSON.stringify(battle.history[i]))
    reconstructed = next.state
  }
  return { id, variant, seats:4, group, mix: group === 7 ? 'mixed' : 'same', seed, rotation,
    modes:setup.map(p => p.mode).join('|'), strategies:setup.map(p => p.strategy).join('|'),
    ...observe(states,battle.history,battle.frames,new Map()) }
}

const rows: ReturnType<typeof run>[] = [], points: ReturnType<typeof freedom> = []
const summary: (ReturnType<typeof distribution>[number] & { variant: Variant })[] = []
for (const id of terrainIds) for (const variant of Object.keys(chosen) as Variant[]) {
  const start = points.length
  points.push(...freedom(id,variant))
  if (points.slice(start).some(p => !p.valid)) continue
  const offset = rows.length
  for (const group of [5,6,7]) for (let n=0; n<2; n++) for (let k=0; k<4; k++) rows.push(run(id,variant,group,n,k))
  summary.push(...distribution(rows.slice(offset)).map(row => ({variant,...row})))
  assert.ok(performance.now()-started < 10 * 60_000)
}

const compare = summary.filter(r => r.subset === 'all').map(r => {
  const local = points.filter(p => p.id === r.id && p.variant === r.variant)
  const min = (key: 'margin' | 'straight' | 'safe') => Math.min(...local.map(p => p[key]))
  const base = summary.find(p => p.id === r.id && p.variant === 'base' && p.subset === 'all')!
  const groupDelta = [5,6,7].map(g => {
    const sample = summary.filter(p => p.id === r.id && p.subset === String(g))
    return sample.find(p => p.variant === r.variant)!.early - sample.find(p => p.variant === 'base')!.early
  })
  const margin = min('margin'), straight = min('straight'), safe = min('safe')
  const space = margin >= (gates ? 1 : 2*settings.radius) && straight >= 12 && safe >= 6
  const games = rows.filter(q => q.id === r.id && q.variant === r.variant)
  const seeds = (side:string) => new Set(games.filter(q => q.gates.includes(side)).map(q => q.seed)).size
  const clear = space && r.quiet <= base.quiet && r.time <= base.time && r.free <= base.free &&
    Math.max(...groupDelta) <= 4
  const better = clear && (gates ?
    r.pressed < 30 && r.firstIn >= 6 && r.firstOut >= 6 && seeds('I') >= 2 && seeds('O') >= 2 &&
      r.allActed >= 20 && r.beforeAttack <= 4 && r.early <= 30 && groupDelta[1]! <= -4 :
    r.early <= base.early - 5 && r.beforeAttack <= base.beforeAttack + 2 && r.allActed >= base.allActed - 1)
  return { id:r.id, variant:r.variant, margin, straight, safe, space:+space, early:r.early, before:r.beforeAttack,
    all:r.allActed, earlyDelta:groupDelta.join('|'), quiet:r.quiet, time:r.time, free:r.free, better:+better }
})
console.table(compare)
if (gates) {
  const traffic = summary.filter(r => ['all','5','6','7'].includes(r.subset)).map(r => {
    const games = rows.filter(q => q.variant === r.variant && (r.subset === 'all' || String(q.group) === r.subset))
    const seeds = (side:string) => new Set(games.filter(q => q.gates.includes(side)).map(q => q.seed)).size
    const slashed = games.flatMap(q => q.deaths.split('|')).filter(d =>
      d.endsWith(':slash') && Number(d.split(':')[0]) <= 120).length
    return { variant:r.variant, subset:r.subset, early:r.early, slashed, firstIn:r.firstIn, firstOut:r.firstOut,
      inSeeds:seeds('I'), outSeeds:seeds('O'), noGate:r.n*4-r.firstIn-r.firstOut, pressed:r.pressed, all:r.allActed }
  })
  file('traffic.csv',csv(traffic))
  console.table(traffic.filter(r => r.subset === 'all'))
}
const total = rows.reduce((s,r) => s+r.ticks,0)
// 對照先前原生四席的彙總。只驗首輪已有的欄位，新補的首招及換線欄位由本次逐局表檢核。
const [columns,...prior] = readFileSync(new URL('initial-summary.csv',root),'utf8').trim().split(/\r?\n/)
for (const record of summary.filter(r => r.variant === 'base')) {
  const line = columns!.split(',').map(k => record[k as keyof typeof record]).join(',')
  assert.ok(prior.includes(line),record.id + ' 重建原出生點與初版探索不同')
}
file('rows.csv',csv(rows))
file('summary.csv',csv(summary))
file('freedom.csv',csv(points))
file('compare.csv',csv(compare))
file('settings.json',JSON.stringify({variants:chosen,matches:rows.length,ticks:total,illegal:0,mismatches:0,
  opening:terrainIds.map(id => {
    const { walls, holes, stages } = getTerrain(id)
    return { id,walls,holes,stage:stages[0] }
  })},null,2)+'\n')
const cost = {node:process.version,matches:rows.length,ticks:total,seconds:+((performance.now()-started)/1000).toFixed(3)}
if (save) file('cost.json',JSON.stringify(cost,null,2)+'\n')
console.log(cost)
