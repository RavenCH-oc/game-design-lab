import type { Vec } from '../core/types.ts'
import type { Camera } from './projection.ts'

export type Label = {
  text: string, color: string, x: number, y: number, width: number, height: number
  kind: 'actor' | 'blade' | 'flight' | 'guide', at: Vec, side?: number, tail?: Vec
}

// 文字 x 在中央，y 在基線。所有距離都以 CSS px 計，與畫布解析度無關。
const order = { actor:0, blade:1, flight:1, guide:2 }
const gap = 3

export function separate(labels: Label[], camera: Camera, depth: boolean, edge = 0, eliminated?: Vec, lift?:number) {
  const { area, zoom } = camera
  // 以頭部及鏢心附近的矩形近似容易被蓋住的部分，角色文字優先。
  const zones = labels.filter(p=>p.kind !== 'guide').map(p=>{
    const actor = p.kind === 'actor'
    return { actor, x:p.at.x, y:p.at.y-(actor && depth ? 0.5*zoom : 0),
      width:zoom*(actor ? 0.90 : 0.70), height:zoom*(actor ? 0.76 : 0.70) }
  })
  // 立體淘汰動畫沒有頭頂字，仍須保留受擊點，避免去回程文字壓到腳圈。
  if (eliminated) zones.push({actor:true,x:eliminated.x,y:eliminated.y-(0.5+0.23*camera.tilt)*zoom,
    width:zoom*0.90,height:zoom*0.76})
  const heads = zones.filter(p=>p.actor)
  // 多個標籤指向同一點時，只按文字行距排開。不同頭部才需要比較各自的安全空間。
  const crowd = heads.some(p=>p.x!==heads[0]!.x || p.y!==heads[0]!.y)
  const feetOffset = ((depth ? 0.5 : 0) + 0.23*camera.tilt)*zoom
  const ringOffset = feetOffset-(lift??0)
  const rx = edge*zoom*(camera.portrait ? camera.tilt : 1)
  const ry = edge*zoom*(camera.portrait ? 1 : camera.tilt)
  const fixed: Label[] = []
  for (const item of labels.slice().sort((a,b)=>order[a.kind]-order[b.kind] || b.y-a.y)) {
    const blade = item.kind === 'blade' || item.kind === 'flight'
    const { x, at, width, height, tail } = item
    const tipGap=zoom*0.1+gap
    // 鏢心在場外時，翻到下方的文字仍可能超出上界。先給一個場內起點再避讓。
    const y = item.y = Math.max(area.y+height+2,Math.min(area.y+area.height-4,item.y))
    const head = at.y-(depth ? 0.5*zoom : 0)
    const actor = item.kind === 'actor' && crowd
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
        if (tail && Math.abs(u-tail.x)<width/2+0.22*zoom &&
            Math.abs(v-height/2-tail.y)<height/2+tipGap-0.01) cost += height*5
        if (edge && item.kind==='flight' && heads.some(p=>Math.abs(u-p.x)<rx+width/2+gap &&
            Math.abs(v-height/2-p.y-ringOffset)<ry+height/2+gap)) cost += height*9
        // 能移到側邊的落鏢文字多留一點腳圈空間。
        if (item.kind === 'blade' && heads.some(p=>Math.abs(u-p.x)<(p.width+width)/2 &&
            Math.abs(v-height/2-p.y)<(p.height+height)/2+zoom*.14)) cost += height*4
        if (zones.some(p=>Math.abs(u-p.x) < (p.width+width)/2 &&
            Math.abs(v-height/2-p.y) < (p.height+height)/2)) cost += height*6
      }
      // 出手點接近柱子或目標時，保持文字與標記的距離，避開標記和頭部。
      if (item.kind === 'guide') {
        const dy = Math.abs(v-height/2-at.y), limit = Math.max(0.9*zoom+0.7*height,2*height)
        // 遠離標記時容易被誤認為另一把鏢。密集處仍找不到空位就先維持距離。
        if (dy > limit) cost += 12*height + 4*(dy-limit)
        if (dy < 0.34*zoom+height/2) cost += 14*height
        if (zones.some(p=>Math.abs(u-p.x)<(p.width+width)/2 &&
            Math.abs(v-height/2-p.y-(p.actor ? feetOffset : 0)) < height/2+(p.actor ? 0.43 : 0.35)*zoom)) cost += 3*height
        if (heads.some(p=>Math.abs(u-p.x)<(p.width+width)/2 &&
            Math.abs(v-height/2-p.y)<(p.height+height)/2)) cost += 6*height
      }
      // 直式近距對投時，角色名可能正好壓在上飛的鏢上。三檔都為鏢心讓出空位。
      if (actor && lift!==undefined && zones.some(p=>!p.actor && Math.abs(u-p.x)<(p.width+width)/2 &&
          Math.abs(v-height/2-p.y)<(p.height+height)/2+gap)) cost += 5*zoom
      if (actor && heads.some(p=>Math.abs(u-p.x)<(p.width+width)/2 &&
          Math.abs(v-height/2-p.y)<(p.height+height)/2)) cost += 4*zoom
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
      if (item.kind === 'guide') {
        tryAt(x,at.y+0.55*zoom+height)
        tryAt(x,at.y-0.55*zoom)
        for (const p of zones) if (Math.abs(p.x-x)<(p.width+width)/2) {
          tryAt(x,p.y-p.height/2-1)
          tryAt(x,p.y+p.height/2+height+1)
          if (p.actor) tryAt(x,p.y+feetOffset+0.43*zoom+height+1)
        }
      }
      if (actor) {
        // 先試上移一行內及兩個頭部之間，沒有足夠間隙才改放自己腳圈下方。
        for (const p of heads) if (Math.abs(p.x-x)<(p.width+width)/2) {
          const above = p.y-p.height/2-1
          if (above<y && y-above<height) tryAt(x,above)
        }
        tryAt(x,head-0.38*zoom-1)
        tryAt(x,at.y+(0.23*camera.tilt+0.62)*zoom+height)
      }
      if (blade) {
        if (tail) {
          tryAt(x,tail.y-tipGap)
          tryAt(x,tail.y+tipGap+height)
        }
        if (edge && item.kind==='flight') for (const p of heads) {
          tryAt(x,p.y+ringOffset+ry+height+gap)
          tryAt(x,p.y+ringOffset-ry-gap)
        }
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
