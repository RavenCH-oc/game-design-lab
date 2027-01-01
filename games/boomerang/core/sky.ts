import type { Vec } from './types.ts'

// 在第一象限給出右岸離中央線的距離，另外三個象限鏡射。
// 岸線在 y=2.2 與 3.8 之間由 x=4 斜接到 x=1。中心始終是獨立陸地。
const far = 4, near = 1, bend = 2.2, mouth = 3.8
const island = { x: 2, y: 1.5 }
const width = far - near, rise = mouth - bend, diagonal = width * bend + rise * far
const eps = 1e-9

function bank(y: number) {
  const height = Math.abs(y)
  if (height <= bend) return far
  if (height >= mouth) return near
  return far - width * (height - bend) / rise
}

export type SkyRegion = 'left' | 'center' | 'right'

// 回傳初始地形的陸塊。當前縮圈外框仍由 inside 判斷，衝刺途中只受塌陷影響。
export function skyRegion(p: Vec): SkyRegion | undefined {
  const x = Math.abs(p.x), y = Math.abs(p.y)
  if (x <= island.x + eps && y <= island.y + eps) return 'center'
  if (x <= 9 + eps && y <= 6 + eps && x >= bank(y) - eps) return p.x < 0 ? 'left' : 'right'
}

// 將整段移動依每條岸線所在直線切開。超出有限線段的切點只會多分一段，
// 後續由各區間中點判斷實際陸塊，極短的穿坑也不依賴等距取樣。
export function skyCuts(a: Vec, d: Vec, cross: (p: number, v: number, edge: number) => void) {
  for (const sign of [-1, 1]) {
    cross(a.x, d.x, sign * near)
    cross(a.x, d.x, sign * far)
    cross(a.x, d.x, sign * island.x)
    cross(a.y, d.y, sign * island.y)
    cross(a.x * rise + a.y * width, d.x * rise + d.y * width, sign * diagonal)
    cross(a.x * rise - a.y * width, d.x * rise - d.y * width, sign * diagonal)
  }
}

// 直岸與斜岸分成梯形。相鄰梯形整條共邊反向重合，供地面和縮圖消除內部接縫。
export function skyFaces(size: Vec): Vec[][] {
  const x = Math.min(size.x, 9), y = Math.min(size.y, 6)
  const u = Math.min(x, island.x), v = Math.min(y, island.y)
  const faces = [[{x:-u,y:-v}, {x:u,y:-v}, {x:u,y:v}, {x:-u,y:v}]]
  if (x <= near) return faces
  const start = x >= far ? 0 : (diagonal - x * rise) / width
  const levels = [-y, ...[-mouth, -bend, bend, mouth].filter(h => Math.abs(h) < y), y]
  for (let i = 1; i < levels.length; i++) {
    let top = levels[i-1]!, bottom = levels[i]!
    if (start) {
      if (bottom <= 0) bottom = Math.min(bottom, -start)
      else top = Math.max(top, start)
    }
    if (bottom <= top) continue
    const a = bank(top), b = bank(bottom)
    if (a >= x && b >= x) continue
    const face = [{x,y:top}, {x,y:bottom}]
    if (b < x - eps) face.push({x:b,y:bottom})
    if (a < x - eps) face.push({x:a,y:top})
    faces.push(face, face.map(p => ({x:-p.x,y:-p.y})))
  }
  return faces
}

// 離岸與落點各留半米。最末段上下缺口已消失，仍能從兩岸雙向進出中島。
export function skyCrossings(size: Vec) {
  const outer = far + 0.5, inner = island.x - 0.5
  const lanes = [
    { a: { x: -outer, y: 0 }, b: { x: -inner, y: 0 } },
    { a: { x: inner, y: 0 }, b: { x: outer, y: 0 } },
  ]
  if (size.y > mouth) for (const sign of [-1, 1]) {
    const y = sign * (mouth + size.y) / 2
    lanes.push({ a: { x: -near - 0.5, y }, b: { x: near + 0.5, y } })
  }
  return lanes
}

// 兩岸各有兩個凹角。角色中心走在岸內，導航折線留少量轉彎空間。
export function skyTurns(padding = 0) {
  return [-1, 1].flatMap(sx => [-1, 1].map(sy => ({x: sx * (far + padding), y: sy * bend})))
}
