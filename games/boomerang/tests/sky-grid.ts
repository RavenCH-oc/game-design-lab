import assert from 'node:assert/strict'
import { createTerrain, getTerrain, preview, type NewTerrainId, type Stage, type Vec } from '../index.ts'
import { crossesVoid, dist, slide, sub } from '../core/geometry.ts'
import { canStand } from '../core/recovery.ts'
import { skyCrossings, skyFaces } from '../core/sky.ts'

// 使用獨立直線式與指定尺寸檢查地面。斜岸通過 (1,3.8)、(4,2.2)，
// 故在各象限可用 8|x| + 15|y| = 65 描述。0 表深淵，2 表中島。
function region(p: Vec) {
  const x = Math.abs(p.x), y = Math.abs(p.y)
  if (x <= 2 && y <= 1.5) return 2
  if (x >= 1 && (x >= 4 || 8*x + 15*y >= 65-1e-9)) return Math.sign(p.x)
  return 0
}

function altar(p: Vec, b: Stage) {
  if (Math.abs(p.x)+Math.abs(p.y) > b.x+b.y-b.cut!+1e-9) return false
  for (const i of [-1,0,1]) {
    if (Math.abs(p.x-3.85*i)<1.05-1e-9 && Math.abs(p.y+2.35*i)<1.05-1e-9) return false
    if (i && Math.hypot(p.x-i*4.6,p.y-i*2.05)<0.88-1e-9) return false
  }
  return true
}

// 在同一側的合法端點之間走直線，只需檢查 y=±2.2 兩個凹角所在的水平線。
function straight(a: Vec, b: Vec) {
  if (region(a) !== region(b)) return false
  if (region(a) === 2) return true
  for (const y of [-2.2,2.2]) {
    const t = (y-a.y)/(b.y-a.y)
    if (t>0 && t<1 && Math.abs(a.x + (b.x-a.x)*t)<4-1e-9) return false
  }
  return true
}

const scale = 20, stride = 1024
const key = (p: Vec) => Math.round(p.x*scale)*stride + Math.round(p.y*scale)

function connected(a: Vec, b: Vec, size: Stage, id: NewTerrainId) {
  return !crossesVoid(a,b,size,id) && dist(slide(a,sub(b,a),id).at(-1)!,b)<1e-8
}

export function verifyGrid(id: NewTerrainId, b: Stage) {
  const cells = new Map<number,Vec>(), groups = new Map<number,number>()
  const contour = id === 'sky-1' ? skyFaces(b) : []
  let scanned = 0
  const nx = Math.floor(b.x*scale), ny = Math.floor(b.y*scale)
  for (let i=-nx; i<=nx; i++) for (let j=-ny; j<=ny; j++) {
    const p = {x:i/scale,y:j/scale}
    const valid = id === 'sky-1' ? !!region(p) : altar(p,b)
    scanned++
    assert.equal(canStand(p,b,id),valid)
    if (contour.length) {
      const drawn = contour.some(face=>face.every((a,n)=>{
        const q = face[(n+1)%face.length]!
        return (q.x-a.x)*(p.y-a.y)-(q.y-a.y)*(p.x-a.x) >= -1e-9
      }))
      assert.equal(drawn,valid)
    }
    if (valid) cells.set(key(p),p)
  }
  const parts: number[] = []
  for (const k of cells.keys()) {
    if (groups.has(k)) continue
    const queue = [k]
    groups.set(k,parts.length)
    for (let i=0; i<queue.length; i++) {
      const here = queue[i]!, p = cells.get(here)!
      for (const d of [1,-1,stride,-stride]) {
        const next = here+d, q = cells.get(next)
        if (!q || groups.has(next) || !connected(p,q,b,id) || !connected(q,p,b,id)) continue
        queue.push(next)
        groups.set(next,parts.length)
      }
    }
    parts.push(queue.length)
  }
  assert.equal(parts.length,id==='sky-1' ? 3 : 1)

  function part(p: Vec) {
    const k = key(p), q = cells.get(k)
    assert.ok(q && connected(p,q,b,id) && connected(q,p,b,id))
    return groups.get(k)!
  }
  if (!b.tick) for (const seats of getTerrain(id).seats) {
    for (const p of createTerrain(0,id,seats).players) part(p.pos)
  }
  const connections = parts.map(()=>new Set<number>())
  let routes = 0, segments = 0
  if (id === 'sky-1') {
    const area = contour.reduce((total,face)=>total+face.reduce((sum,p,i)=>{
      const q=face[(i+1)%face.length]!
      return sum+(p.x*q.y-p.y*q.x)/2
    },0),0)
    const ramp = Math.min(1.6,Math.max(0,b.y-2.2))
    const quadrant = (b.x-4)*Math.min(3.8,b.y)+15/16*ramp**2+(b.x-1)*Math.max(0,b.y-3.8)
    assert.ok(Math.abs(area-(12+4*quadrant))<1e-8)
    const points = [...cells.values()]
    for (let i=0; i<4096; i++) {
      const a = points[i*7 % points.length]!, z = points[(i*997+181) % points.length]!
      assert.equal(crossesVoid(a,z,b,id), !straight(a,z))
      segments++
    }
    for (const {a,b:q} of skyCrossings(b)) for (const [start,end] of [[a,q],[q,a]] as const) {
      const flight = preview(start,sub(end,start),b.tick,id)
      assert.equal(flight.how,'safe')
      assert.ok(dist(flight.pos,end)<1e-9)
      assert.notEqual(part(start),part(end))
      connections[part(start)]!.add(part(end))
      routes++
    }
  }
  for (const start of connections.keys()) {
    const reachable = new Set([start])
    for (const i of reachable) for (const next of connections[i]!) reachable.add(next)
    assert.equal(reachable.size,parts.length)
  }
  return { id, tick:b.tick, scanned, standable:cells.size, parts, routes, segments }
}
