import { gameInfo, settings as c } from '../core/config.ts'
import { bounds, crossesVoid, dist, warning } from '../core/geometry.ts'
import { skyCrossings, skyRegion, skyTurns, type SkyRegion } from '../core/sky.ts'
import type { Fighter, Vec } from '../core/types.ts'

const corners = skyTurns()
type Crossing = { a: Vec, b: Vec, target: SkyRegion, stage: number }

// 同一岸的最短步行路線只可能在上下兩個凹角轉折。此處只估計時間，
// 選定起跳點後仍由原本的尋路器、移動評分與煞停檢查決定實際步行方向。
function walk(a: Vec, b: Vec, size: Vec) {
  if (!crossesVoid(a, b, size, 'sky-1')) return dist(a,b)
  const turn = (p: Vec) => corners.find(q => p.x*q.x > 0 && p.y*q.y > 0 && Math.abs(p.x) < Math.abs(q.x)) ?? p
  const u = turn(a), v = turn(b)
  return dist(a,u) + dist(u,v) + dist(v,b)
}

// 只在目標位於其他陸塊時規劃交通用衝刺。比較直達和中繼的預估抵達刻，
// 步行可以與冷卻並行。收到縮圈預警後不再朝即將消失的缺口出發。
export function skyGate(self: Fighter, goal: Vec, tick: number, pace: number, side: number,
  previous?: Crossing): Crossing | undefined {
  if (self.dash) return
  const origin = skyRegion(self.pos), target = skyRegion(goal)
  if (!origin || !target || origin === target) return
  const size = bounds(tick, 'sky-1')
  const nextSize = warning(tick, 'sky-1') ?? size
  // 追逐會移動的目標時，每次觀測都重選上、下路會讓雙方沿岸來回掉頭。
  // 保留通往同一陸塊的跨線，直到換岸、換目標區或開始下一次收縮預警。
  if (previous && previous.stage === nextSize.tick && previous.target === target &&
      skyRegion(previous.a) === origin) return previous
  // 若剛好從兩端同時渡過，繼續走最近的端路只會再度互換兩岸。
  // 此時改從中島銜接，在同一陸塊重會後便不再保留上一次跨線。
  const swapped = origin !== 'center' && target !== 'center' &&
    previous?.target === origin && skyRegion(previous.a) === target
  const lanes = skyCrossings(nextSize).flatMap(({a,b}) => [{a,b}, {a:b,b:a}])
  const walkTicks = (a: Vec, b: Vec) => walk(a,b,size) * gameInfo.hz / (pace * c.run)
  let best = Infinity, choice: typeof lanes[number] | undefined
  for (const gate of lanes) {
    const { a, b } = gate
    if (skyRegion(a) !== origin || (swapped && skyRegion(b) !== 'center')) continue
    const land = Math.max(self.cooldown, walkTicks(self.pos,a)) + c.duration
    let cost = Infinity
    if (skyRegion(b) === target) cost = land + walkTicks(b,goal)
    else if (skyRegion(b) === 'center') for (const next of lanes) {
      if (skyRegion(next.a) !== 'center' || skyRegion(next.b) !== target) continue
      cost = land + Math.max(c.cooldown - c.duration, walkTicks(b,next.a)) + c.duration + walkTicks(next.b,goal)
    }
    // 上下路徑等長時沿用當前側向偏好，半轉換邊後不偏向同一條岸。
    if (cost < best || (cost === best && choice && (a.y-choice.a.y) * side * (goal.x-self.pos.x) > 0)) {
      best = cost
      choice = gate
    }
  }
  return choice && { ...choice, target, stage:nextSize.tick }
}
