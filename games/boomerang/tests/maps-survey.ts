import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { settings as c } from '../core/config.ts'
import { getMap, mapIds, type ArenaMap } from '../core/maps.ts'
import { dist } from '../core/geometry.ts'
import type { Vec } from '../core/types.ts'

// 僅用於配置預篩。未通過的資料不註冊到遊戲，也不覆寫其他房間的場地。
type Shape = Pick<ArenaMap, 'pillars' | 'holes'> & { id: string }
const pair = (id: string, x: number, y: number): Shape =>
  ({ id, pillars: [{ x: -x, y }, { x, y: -y }], holes: [] })
const corners = (id: string, x: number, y: number): Shape =>
  ({ id, pillars: [-x, x].flatMap(x => [{ x, y: -y }, { x, y }]), holes: [] })
const groups = {
  H: [getMap('harbor-1'), pair('inner', 2.8, 0)],
  G: [getMap('grove-1'), pair('wide', 4.5, 1.35), pair('shallow', 4.2, 0.9)],
  K: [getMap('kiln-1'), { id: 'rim', pillars: c.pillars, holes: [
    { left: -0.8, right: 0.8, top: -3.775, bottom: -2.825 },
    { left: -0.8, right: 0.8, top: 2.825, bottom: 3.775 },
  ] }],
  A: [getMap('aurora-1'), corners('outer', 4.85, 2.9), corners('middle', 4.1, 2.2)],
}
const body = c.pillar + c.radius
const resolution = 10
const round = (value: number) => +value.toFixed(4)
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))
const duel = Object.values(c.starts).flatMap(({ x, y }) => [{ x, y }, { x: -x, y }])
const group = corners('spawn', c.royaleStart.x, c.royaleStart.y).pillars

// 可走區以角色中心計。格點之間只沿水平或垂直邊連通，仍檢查邊線有無擦柱或穿坑。
function open(shape: Shape, a: Vec, b = a) {
  const left = Math.min(a.x, b.x), right = Math.max(a.x, b.x)
  const top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y)
  if (shape.holes.some(h => left < h.right && right > h.left && top < h.bottom && bottom > h.top)) return false
  return shape.pillars.every(p =>
    Math.hypot(p.x - clamp(p.x, left, right), p.y - clamp(p.y, top, bottom)) >= body - 1e-9)
}

function grid(shape: Shape, size: Vec) {
  const nx = Math.round(size.x * resolution), ny = Math.round(size.y * resolution)
  const width = nx * 2 + 1, last = width * (ny * 2 + 1)
  const points = Array.from({ length: last }, (_, i) =>
    ({ x: (i % width - nx) / resolution, y: (Math.floor(i / width) - ny) / resolution }))
  const free = points.map(p => open(shape, p))
  const available = free.filter(Boolean).length
  const start = ny * width + nx
  const queue = free[start] ? [start] : []
  free[start] = false
  for (let i = 0; i < queue.length; i++) {
    const k = queue[i]!
    for (const n of [k - width, k + width, k - 1, k + 1]) {
      if (free[n] && Math.abs(n % width - k % width) <= 1 && open(shape, points[k]!, points[n]!)) {
        queue.push(n)
        free[n] = false
      }
    }
  }
  return { available, unreachable: available - queue.length }
}

function gaps(shape: Shape, stage: Vec) {
  const lanes: number[] = []
  const gap = (width: number) => { if (width > 1e-9) lanes.push(width) }
  for (const p of shape.pillars) {
    // 中心已在圈外的柱若仍突出，取圓與邊界相交的弦長。
    const dx = Math.max(0, Math.abs(p.x) - stage.x), dy = Math.max(0, Math.abs(p.y) - stage.y)
    if (dy < body) gap(stage.x - Math.abs(p.x) - Math.sqrt(body * body - dy * dy))
    if (dx < body) gap(stage.y - Math.abs(p.y) - Math.sqrt(body * body - dx * dx))
  }
  for (const h of shape.holes) {
    if (h.top >= stage.y || h.bottom <= -stage.y || h.left >= stage.x || h.right <= -stage.x) continue
    gap(stage.x - h.right)
    gap(stage.x + h.left)
    gap(stage.y - h.bottom)
    gap(stage.y + h.top)
  }
  return lanes.length ? round(Math.min(...lanes)) : null
}

function survey(shape: Shape) {
  const { id, pillars, holes } = shape
  const initial = c.stages[0]
  const area = holes.reduce((n, h) => n + (h.right - h.left) * (h.bottom - h.top), 0)
  const pitPercent = area / (4 * initial.x * initial.y) * 100
  const spawn = (list: readonly Vec[]) => list.every(p =>
    Math.abs(p.x) <= initial.x && Math.abs(p.y) <= initial.y && open(shape, p))
  const duelSafe = spawn(duel), groupSafe = spawn(group)
  const disjoint = pillars.every((p, i) => pillars.every((q, j) => i === j || dist(p, q) > 2 * body) &&
    holes.every(h => Math.hypot(p.x - clamp(p.x, h.left, h.right), p.y - clamp(p.y, h.top, h.bottom)) > body))
  const stages = c.stages.map(size => ({ tick: size.tick, ...grid(shape, size), lane: gaps(shape, size) }))
  const narrowest = Math.min(...stages.map(s => s.lane ?? Infinity))
  const openCenter = pillars.every(p => Math.abs(p.y) > c.pillar + c.blade)
  const final = c.stages.at(-1)!
  const clearFinal = pillars.every(p => Math.hypot(Math.max(0, Math.abs(p.x) - final.x),
    Math.max(0, Math.abs(p.y) - final.y)) >= body)
  const pass = duelSafe && groupSafe && disjoint && pitPercent <= 2 && narrowest >= 0.2 &&
    stages.every(s => !s.unreachable)
  return { id, pillars, holes, duelSafe, groupSafe, disjoint, pitPercent: round(pitPercent), openCenter,
    clearFinal, narrowest, stages, pass }
}

const rows = Object.entries(groups).map(([family, shapes]) => {
  const cases = shapes.map(survey)
  const choices = cases.filter(row => row.pass).sort((a, b) => {
    if (family === 'H') return +('harbor-1' === b.id) - +('harbor-1' === a.id)
    if (family === 'G' && b.openCenter !== a.openCenter) return +b.openCenter - +a.openCenter
    if (family === 'A' && b.clearFinal !== a.clearFinal) return +b.clearFinal - +a.clearFinal
    return b.narrowest - a.narrowest
  })
  return { family, cases, selected: choices[0]?.id }
})
const output = { gridMetres: 1 / resolution, control: survey(getMap()), rows }
console.table([output.control, ...rows.flatMap(row => row.cases)].map(({ pillars, holes, stages, ...rest }) =>
  ({ ...rest, isolated: stages.reduce((sum, s) => sum + s.unreachable, 0) })))
assert.deepEqual(rows.map(row => row.selected), mapIds.slice(1))
if (process.argv.includes('--write')) {
  writeFileSync(new URL('../trials/maps/survey.json', import.meta.url), JSON.stringify(output, null, 2) + '\n')
}
