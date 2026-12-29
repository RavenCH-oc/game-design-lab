import { gameInfo, settings as c } from '../core/config.ts'
import { radii } from '../core/contact.ts'
import type { Vec } from '../core/types.ts'
import type { Case, Shape } from './terrain-survey-cases.ts'
import { blocked, clear, opposite, round } from './terrain-survey-geometry.ts'

// 四席，各牆自中央向外。測試配置不佔用遊戲的地圖 ID。
function gates(code: string, change: string, x: number, y: number,
  innerX: number, innerY: number, outerX: number, outerY: number): Case {
  const walls = [
    { a:{x:innerX,y:0}, b:{x:outerX,y:0} },
    { a:{x:0,y:innerY}, b:{x:0,y:outerY} },
  ].flatMap(({a,b}) => [{a,b,r:0.35}, {a:opposite(a),b:opposite(b),r:0.35}])
  const stages = [
    [x,y,0.8], [7.3,4.85,0.9], [6,4,0.6], [4.5,3.1,0.6], [3.1,2.2,0.6],
  ].map(([x,y,cut],i) => ({ tick:c.stages[i]!.tick, x:x!, y:y!, cut:cut! }))
  return { code,change,shape:{
    walls, stages, holes:[], royale:c.royaleStart, duel:c.royaleStart,
  } }
}
export const gateCases = [
  gates('G1','雙軸等寬',9,6, 2.3,2.3, 6.95,4.3),
  gates('G2','緊縮中央',9,6, 1.2,1.2, 6.95,4.3),
  gates('G3','放寬長軸',9,6, 4.35,2.3, 6.95,4.3),
  gates('G4','短外牆',9,6, 2.3,2.3, 6,3.4),
  gates('G5','放寬長軸並加長外牆',9,6, 4.35,2.3, 7.35,4.45),
  gates('G6','只擴大場地',10,7, 4.35,2.3, 7.35,4.45),
  gates('G7','大場加長外牆',10,7, 4.35,2.3, 8.35,5.45),
  gates('G8','大場加長外牆並放寬雙軸',10,7, 4.8,2.95, 8.35,5.45),
]

const distance = (p: Vec, q: Vec) => Math.hypot(p.x-q.x,p.y-q.y)
const origin = {x:0,y:0}
const run = (ticks: number) => {
  let metres = 0
  for (let i=1; i<=ticks; i++) metres += Math.min(c.run,i*c.acceleration/gameInfo.hz)/gameInfo.hz
  return metres
}

function route(s: Shape, p: Vec, q: Vec, pad: number) {
  const b = s.stages[0]!, next = s.stages[1]!
  const xAxis = p.x===q.x
  const point = (u: number) => xAxis ? {x:u*Math.sign(p.x),y:0} : {x:0,y:u*Math.sign(p.y)}
  const [wall] = s.walls.filter(w => xAxis ? w.b.x*p.x>0 : w.b.y*p.y>0)
  const inside = distance(origin,wall!.a)
  const inner: number[] = [], outer: number[] = []
  // 沿牆軸每 5 cm 選一個可行的過門點。由兩端出生連至同一點的最短折線是可走上界。
  for (let i=0; i<=(xAxis?b.x:b.y)*20; i++) {
    const u=i/20, at=point(u)
    if (!clear(s,b,at,p,pad) || !clear(s,b,at,q,pad)) continue
    if (u<inside) inner.push(u)
    else outer.push(u)
  }
  function best(list: number[]) {
    if (!list.length) return null
    const best = list.map(u=>point(u)).sort((a,b)=>distance(a,p)-distance(b,p))[0]!
    return { at:best, count:list.length, length:round(distance(best,p)+distance(best,q)) }
  }
  const middle=best(inner), rim=best(outer)
  return {
    xAxis, middle, rim, center:clear(s,b,origin,p,pad) && clear(s,b,origin,q,pad) ?
      round(distance(origin,p)+distance(origin,q)) : null,
    delta:middle && rim ? round(Math.abs(middle.length-rim.length)) : null,
    retreat:rim && clear(s,next,p,p,pad) && distance(rim.at,p)<=run(c.warning),
  }
}

// 只移動其中一席，對手保持在最近的原出生點。投鏢的角度取角色連線。
// 出生後一秒的直線步行範圍內，每 0.25 m 檢查 72 個方位，牆擋下的移動不入分母。
function firstSecond(s: Shape, p: Vec, nearest: Vec) {
  const b=s.stages[0]!, reach=c.range+radii.A
  let total=0, exposed=0, first: number|null=null
  for (let j=0; j<=run(gameInfo.hz)*4; j++) for (let i=0; i<(j?72:1); i++) {
    const a=i*Math.PI/36, at={x:p.x+j/4*Math.cos(a),y:p.y+j/4*Math.sin(a)}
    if (!clear(s,b,at,p)) continue
    total++
    if (distance(at,nearest)<=reach && !blocked(s,at,nearest,c.blade)) {
      first ??= j/4
      exposed++
    }
  }
  return { total, exposed, first }
}

export function gateMetrics(s: Shape, pad: number) {
  const { x, y } = s.royale
  const starts = [opposite(s.royale), s.royale, {x:-x,y}, {x,y:-y}]
  const routes = starts.flatMap((p,i) => starts.slice(i+1)
    .filter(q=>p.x===q.x || p.y===q.y).map(q=>route(s,p,q,pad)))
  const initial = starts.map(p=>firstSecond(s,p,{x:p.x,y:-p.y}))
  const cross = starts.every(p=>!blocked(s,p,opposite(p),c.blade))
  const shield = starts.every(p=>blocked(s,p,{x:p.x,y:-p.y},c.blade) && blocked(s,p,{x:-p.x,y:p.y},c.blade))
  const free = s.stages.every(b=>clear(s,b,origin,origin,2*c.radius))
  const options = routes.every(r=>r.delta!==null && r.retreat && r.center!==null)
  const maxDelta = options ? Math.max(...routes.map(r=>r.delta!)) : null
  return { cross, shield, free, options, maxDelta, routes, initial }
}
