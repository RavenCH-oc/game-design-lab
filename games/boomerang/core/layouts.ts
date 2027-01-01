import { settings } from './config.ts'
import type { Capsule, Pit, Stage, Terrain, TerrainId } from './terrain.ts'
import type { Vec } from './types.ts'

// 壁體以兩端圓心和半徑定義。兩端相同即為圓柱。資料和預設各自獨立。
const point = (x: number, y: number) => Object.freeze({ x, y })
const opposite = (p: Vec) => point(-p.x, -p.y)
function pair(x: number, y: number, r: number, u = x, v = y): Capsule[] {
  const a = point(x, y), b = point(u, v)
  return [Object.freeze({ a, b, r }), Object.freeze({ a: opposite(a), b: opposite(b), r })]
}

function field(id: TerrainId, name: string, hint: string,
  sizes: readonly [number, number, number][], walls: Capsule[], holes: Pit[] = [],
  royale = point(6.5,4), seats: (2|4)[] = [2,4]): Terrain {
  const stages: Stage[] = sizes.map(([x,y,cut], i) => Object.freeze({
    tick: settings.stages[i]!.tick, x, y, cut,
  }))
  return Object.freeze({
    id, name, hint, seats: Object.freeze(seats),
    duel: seats.includes(2) ? point(6.5,0) : royale, royale,
    stages: Object.freeze(stages), walls: Object.freeze(walls),
    holes: Object.freeze(holes.map(h => Object.freeze(h))), pillars: Object.freeze([]),
  })
}

const altarStages: [number, number, number][] = [
  [9, 6, 3.4], [7.5, 5, 2.4], [6.4, 4.5, 1.8], [5.2, 3.65, 1.3], [4.1, 3.1, 1.1],
]
const altar = (id: 'altar-1' | 'altar-3', name: string, hint: string, holes: Pit[]) =>
  field(id, name, hint, altarStages, pair(4.6, 2.05, 0.52), holes, point(5.55,4.8))

export const terrains: Readonly<Record<TerrainId,Terrain>> = Object.freeze({
  'castle-1': field('castle-1', '斷垣古堡', '沿斜牆繞背，雙人可在撞牆前折返。', [
    [9, 6, 1.9], [7.5, 5, 1.3], [6, 4.2, 1.1], [5.1, 3.4, 0.8], [2.5, 2.3, 1.15],
  ], [...pair(2.4, -0.7, 0.35, 3.35, 1.55), ...pair(6.15, -1.95, 0.53)]),
  'bridges-1': field('bridges-1', '雙橋港灣', '走橋留衝刺，或貼岸衝過 2.6 m 水道。', [
    [9, 6, 0], [7.5, 5, 0], [6, 4.2, 0], [5.2, 3.75, 0], [3.4, 2.8, 0],
  ], pair(3.25, -1.95, 0.54), [
    { left: -1.3, right: 1.3, top: -10, bottom: -3.85 },
    { left: -1.3, right: 1.3, top: -1.15, bottom: 1.15 },
    { left: -1.3, right: 1.3, top: 3.85, bottom: 10 },
  ]),
  'altar-1': altar('altar-1', '熔岩祭壇', '隔坑出鏢或沿岸踢落。貼長邊可衝過 2.9 m。', [
    { left: -2.75, right: 2.75, top: -1.45, bottom: 1.45 },
  ]),
  'outpost-1': field('outpost-1', '四門哨站', '搶中門或繞外牆。20 秒前撤回內側。', [
    [10, 7, 0.8], [7.3, 4.85, 0.9], [6, 4, 0.6], [4.5, 3.1, 0.6], [3.1, 2.2, 0.6],
  ], [...pair(4.8,0,0.35,8.35,0), ...pair(0,2.95,0.35,0,5.45)], [], point(6.5,4), [4]),
  'sky-1': field('sky-1', '浮空島', '兩端可直衝過岸。走中島要等衝刺冷卻再出發。', [
    [9, 6, 0], [7.5, 5.6, 0], [6.5, 5.1, 0], [5.7, 4.65, 0], [5.25, 2.05, 0],
  ], []),
  'altar-3': altar('altar-3', '熔岩祭壇・三坑錯位', '繞中路、沿岸踢落，或衝過 2.1 m 小坑。', [
    { left: -4.9, right: -2.8, top: 1.3, bottom: 3.4 },
    { left: -1.05, right: 1.05, top: -1.05, bottom: 1.05 },
    { left: 2.8, right: 4.9, top: -3.4, bottom: -1.3 },
  ]),
})
