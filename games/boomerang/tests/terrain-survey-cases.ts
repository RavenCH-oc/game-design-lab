import { settings as c } from '../core/config.ts'
import { terrains } from '../core/layouts.ts'
import { getMap } from '../core/maps.ts'
import type { Capsule, Pit, Terrain } from '../core/terrain.ts'

// 對照及淘汰案不註冊版本。只有基準幾何和選定資料進遊戲，這裡的編號僅供比較。
export type Shape = Pick<Terrain, 'duel' | 'royale' | 'stages' | 'holes' | 'walls'>
export type Case = { code: string, change: string, shape: Shape }
function reference(id: 'harbor-1' | 'grove-1' | 'aurora-1'): Case {
  const { name, pillars, holes } = getMap(id)
  return { code: id, change: name, shape: {
    duel: c.starts.duel, royale: c.royaleStart, stages: c.stages, holes,
    walls: pillars.map(p => ({ a:p, b:p, r:c.pillar })),
  } }
}

function pair(x: number, y: number, r: number, u = x, v = y): Capsule[] {
  return [
    { a: {x,y}, b:{x:u,y:v}, r },
    { a: {x:-x,y:-y}, b:{x:-u,y:-v}, r },
  ]
}
function pit(width: number, height: number): Pit {
  return { left:-width/2, right:width/2, top:-height/2, bottom:height/2 }
}
function water(width: number, ...intervals: [number,number][]): Pit[] {
  return intervals.map(([top,bottom]) => ({ left:-width/2, right:width/2, top, bottom }))
}

// 尺寸對照只改邊界，保留實體、坑、出生及最後一圈。前四段逐步收回尺寸差。
function resized(shape: Shape, factor: number) {
  const start = shape.stages[0]!
  return shape.stages.map(({ x,y,cut=0,tick }, i) => {
    const delta = (factor-1) * (1 - i/4)
    return { x:x+delta*start.x, y:y+delta*start.y, cut:cut*(1+delta), tick }
  })
}

function family(base: Terrain, group: string, other: [string, Partial<Shape>][]): Case[] {
  const { stages, holes, walls } = base
  const duel = c.starts.duel, royale = c.royaleStart
  const shapes: [string, Partial<Shape>][] = [
    [base.name+'初稿', {}], ...other,
    ['小場 15×10', { stages:resized(base, 5/6) }],
    ['大場 27×18', { stages:resized(base, 1.5) }],
    ['縮短出生距離', { duel:{x:5.7,y:0}, royale:{x:6.5,y:3.2} }],
  ]
  return shapes.map(([change, override], i) => ({
    code: group+(i+1), change, shape:{ duel, royale, stages, holes, walls, ...override },
  }))
}

// 保存第一輪五段輪廓。比較完 30 個配置後才用加嚴的岸距檢查修訂晚圈。
function draft(base: Terrain, i: number, x: number, y: number, cut: number) {
  const stages = base.stages.map((s,n) => i===n ? { tick:s.tick, x,y,cut } : s)
  return {...base, stages}
}
const castle = draft(terrains['castle-1'],4,2.9,2,0.6)
const bridges = draft(terrains['bridges-1'],3,4.9,3.5,0)
const altar = draft(terrains['altar-1'],2,6,4.3,1.8)
const guards = castle.walls.slice(2)
const corners = [...altar.walls, ...pair(4.6,-2.05,0.52)]

export const cases: Case[] = [
  reference('harbor-1'), reference('grove-1'), reference('aurora-1'),
  ...family(castle, 'C', [
    ['外柱改空地', { walls:castle.walls.slice(0,2) }],
    ['對齊長牆', { walls:[...pair(3,-2.3,0.35,3,2.3), ...guards] }],
    ['單片直牆中央封路', { walls:[{ a:{x:0,y:-3}, b:{x:0,y:3}, r:0.4 }, ...guards] }],
    ['水平通廊', { walls:[...pair(0.35,1.8,0.35,4.65,1.8), ...guards] }],
    ['中間留門', { walls:[...pair(2.8,0.75,0.35,3.4,2.85), ...guards] }],
    ['交錯雙層掩體', { walls:[...castle.walls, ...pair(0.45,2.65,0.3,1.85,3.4)] }],
  ]),
  ...family(bridges, 'B', [
    ['僅中央一橋', { holes:water(2.6, [-10,-1.35],[1.35,10]) }],
    ['三橋', { holes:water(2.6, [-10,-4.5],[-2.5,-0.8],[0.8,2.5],[4.5,10]) }],
    ['雙橋靠外', { holes:water(2.6, [-10,-4.9],[-3,3],[4.9,10]) }],
    ['窄水道', { holes:water(1.5, [-10,-3.85],[-1.15,1.15],[3.85,10]) }],
    ['寬水道', { holes:water(4, [-10,-3.85],[-1.15,1.15],[3.85,10]) }],
    ['橋頭無柱', { walls:[] }],
  ]),
  ...family(altar, 'A', [
    ['小方坑', { holes:[pit(3.1,3.1)] }],
    ['深坑大環', { holes:[pit(6.8,5.4)] }],
    ['雙坑中路捷徑', { holes:[
      { left:-3.5, right:-1, top:-1.95, bottom:1.95 },
      { left:1, right:3.5, top:-1.95, bottom:1.95 },
    ] }],
    ['無掩體', { walls:[] }],
    ['四角柱', { walls:corners }],
    ['六柱', { walls:[...corners,...pair(0,3.8,0.5)] }],
  ]),
]
