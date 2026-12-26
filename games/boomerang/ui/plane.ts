import type { Vec } from '../core/types.ts'
import type { Camera } from './projection.ts'

export const heights = { P0:0, P1:0.28, P2:0.56 } as const
export type Plane = keyof typeof heights
type Axes = Pick<Camera,'portrait'|'tilt'>

export const pitch = (axes:Axes) => axes.portrait ? Math.min(1 / axes.tilt, 0.84) : Math.min(axes.tilt, 0.81)

// 正交相機下，沿鏡頭射線找到與高度 h 同像素的地面點。反解只須換成 -h。
// 直式的上方是世界 +x，橫式則為 -y。相對方向、鏡頭平移與縮放都不用補償。
export function planePoint(p:Vec, axes:Axes, h:number):Vec {
  if (!h) return p
  const sine=pitch(axes)
  const distance=h*Math.sqrt(1-sine*sine)/sine
  return axes.portrait ? {x:p.x+distance,y:p.y} : {x:p.x,y:p.y-distance}
}

export function planeCaption(mode:Plane, depth:boolean, compact=false) {
  const name=compact ? mode : {P0:'P0 腳底',P1:'P1 腰部',P2:'P2 胸口'}[mode]
  return (depth ? name : '2D P0')+' · B 0.58 m'
}
