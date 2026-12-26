import type { Vec } from '../core/types.ts'
import type { Camera } from './projection.ts'

export type Label = {
  text: string, color: string, x: number, y: number, width: number, height: number
  kind: 'actor' | 'blade' | 'flight' | 'guide', at: Vec, side?: number
}

// 文字 x 在中央，y 在基線。所有距離都以 CSS px 計，與畫布解析度無關。
const order = { actor:0, guide:1, blade:2, flight:2 }
const gap = 3

export function separate(labels: Label[], camera: Camera, depth: boolean) {
  const { area, zoom } = camera
  // 以頭部及鏢心附近的矩形近似容易被蓋住的部分，角色文字優先。
  const zones = labels.filter(p=>p.kind !== 'guide').map(p=>{
    const actor = p.kind === 'actor'
    return { x:p.at.x, y:p.at.y-(actor && depth ? 0.5*zoom : 0),
      width:zoom*(actor ? 0.90 : 0.70), height:zoom*(actor ? 0.76 : 0.70) }
  })
  const fixed: Label[] = []
  for (const item of labels.slice().sort((a,b)=>order[a.kind]-order[b.kind] || b.y-a.y)) {
    const blade = item.kind === 'blade' || item.kind === 'flight'
    const { x, y, at, width, height } = item
    let best = Infinity
    function tryAt(u: number, v: number, side = 0) {
      if (v < area.y+height+2 || v > area.y+area.height-4 ||
          u < area.x+width/2+3 || u > area.x+area.width-width/2-3) return
      if (fixed.some(p=>Math.abs(u-p.x)<(width+p.width)/2+gap &&
          v > p.y-p.height-gap && v < p.y+height+gap)) return
      let cost = Math.hypot(v-y,u-x)
      if (blade) {
        // 原位可能因場外武器而被裁到邊緣。評分先排除遠離鏢心的空位，避免被誤認成另一人的文字。
        const limit = Math.max(zoom*0.8+height*0.7, height*2, Math.hypot(x-at.x,y-height/2-at.y))
        if (Math.hypot(u-at.x,v-height/2-at.y) > limit) cost += height*10
        if (zones.some(p=>Math.abs(u-p.x) < (p.width+width)/2 &&
            Math.abs(v-height/2-p.y) < (p.height+height)/2)) cost += height*6
      }
      if (cost >= best) return
      best = cost
      item.x = u
      item.y = v
      item.side = side
    }
    tryAt(x,y)
    if (best > 0) {
      // 角色和瞄準文字始終留在原垂線，只在衝突時調整高度。
      for (const p of fixed) if (Math.abs(x-p.x)<(width+p.width)/2+gap) {
        tryAt(x,p.y-p.height-gap)
        tryAt(x,p.y+height+gap)
      }
      if (blade) {
        // 飛行與折返的文字須沿鏢心垂線。只有落鏢提示可以移向側邊。
        if (item.kind === 'blade') {
          const space = width/2 + zoom*0.56 + 2
          for (const sign of [1,-1]) tryAt(at.x+space*sign,at.y+height*0.4,sign)
        }
        tryAt(x,at.y+zoom*0.56+height)
        // 尋找同一垂線上剛好避開人物和武器的最近空位。
        for (const p of zones) if (Math.abs(x-p.x)<(width+p.width)/2) {
          tryAt(x,p.y-p.height/2-1)
          tryAt(x,p.y+p.height/2+height+1)
        }
      }
    }
    fixed.push(item)
  }
}
