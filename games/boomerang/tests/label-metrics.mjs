// Canvas fillText 的中心 x、字母基線 y、文字寬度及字型高度，單位皆為 CSS px。
import assert from 'node:assert/strict'

export function overlaps(labels) {
  let pairs = 0
  for (let i=0;i<labels.length;i++) for (let j=i+1;j<labels.length;j++) {
    const [,x0,y0,w0,h0] = labels[i], [,x1,y1,w1,h1] = labels[j]
    const width = Math.min(x0+w0/2,x1+w1/2) - Math.max(x0-w0/2,x1-w1/2)
    const height = Math.min(y0,y1) - Math.max(y0-h0,y1-h1)
    if (width > 1 && height > 1) pairs++
  }
  return pairs
}

export function extremes(records) {
  const out = {}
  let high = 0
  for (const { screen, map, group, frames } of records) frames.forEach((labels,tick)=>{
    const count = overlaps(labels)
    if (count) out.first ??= { screen,map,group,tick,count }
    if (count > high) {
      high = count
      out.most = { screen,map,group,tick,count }
    }
  })
  return out
}

export function measure(records, base = records, by = 'screen') {
  assert.equal(records.length,base.length)
  const result = {}
  records.forEach(({ screen,map,group,frames },i)=>{
    const prev = base[i]
    assert.deepEqual([screen,map,group,frames.length],[prev.screen,prev.map,prev.group,prev.frames.length])
    const key = by === 'all' ? 'all' : by === 'screen' ? screen : map+'-'+group
    const s = result[key] ??= { frames:0,labels:0,max:0,collisions:0,pairs:0,moved:0,dx:0,dy:0,actorDx:0,side:0,air:0,airShift:0 }
    frames.forEach((labels,tick)=>{
      const old = prev.frames[tick]
      const n = overlaps(labels)
      s.frames++
      s.collisions += Number(n>0)
      s.pairs += n
      s.labels += labels.length
      s.max = Math.max(s.max,labels.length)
      assert.equal(labels.length,old.length)
      labels.forEach(([name,x,y,w,h],k)=>{
        const [before,l,t,width,height] = old[k]
        assert.deepEqual([name,w,h],[before,width,height])
        s.moved += Number(x!==l || y!==t)
        if (/^(去|回|停)$/.test(name)) {
          s.air++
          s.airShift += Number(x!==l)
        }
        if (x!==l) {
          if (/鏢$|^(去|回|停)$/.test(name)) s.side++
          else s.actorDx = Math.max(s.actorDx,Math.abs(x-l))
        }
        s.dx = Math.max(s.dx,Math.abs(x-l))
        s.dy = Math.max(s.dy,Math.abs(y-t))
      })
    })
  })
  for (const s of Object.values(result)) {
    s.dx = Number(s.dx.toFixed(3))
    s.dy = Number(s.dy.toFixed(3))
  }
  return result
}
