import type { Area } from './projection.ts'

export type Label = {
  text: string, color: string, x: number, y: number, width: number, height: number
  kind: 'actor' | 'blade' | 'guide'
}

// 在螢幕空間排文字。保持角色所在的垂線，名稱優先，其次是手動瞄準和武器。
// 有衝突才挪到相鄰空位，先放前排角色，避免後排的名字蓋在前排的頭上。
export function separate(labels: Label[], area: Area) {
  const order = { actor:0, guide:1, blade:2 }
  const fixed: Label[] = []
  for (const item of labels.slice().sort((a,b)=>order[a.kind]-order[b.kind] || b.y-a.y)) {
    const column = fixed.filter(p=>Math.abs(item.x-p.x)<(item.width+p.width)/2+3)
    const gap = 3
    const clashes = (y:number) => column.some(p=>y > p.y-p.height-gap && y < p.y+item.height+gap)
    if (clashes(item.y)) {
      let best = item.y, cost = Infinity
      for (const other of column) for (const y of [other.y-other.height-gap, other.y+item.height+gap]) {
        if (y < area.y+item.height+2 || y > area.y+area.height-4 || clashes(y)) continue
        const delta = Math.abs(y-item.y)
        if (delta < cost) { best = y; cost = delta }
      }
      item.y = best
    }
    fixed.push(item)
  }
}
