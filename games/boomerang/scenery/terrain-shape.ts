import { outline, type Capsule, type Pit, type Stage, type TerrainId } from '../core/terrain.ts'
import type { Vec } from '../core/types.ts'

export const tones = {
  sea: '#113653', floor: '#c3d4dc', grid: '#aabecb', cliff: '#334f69', rail: '#213a53',
  edge: '#ffcc57', alert: '#ff5850', wall: '#314a67', lip: '#adc5df', base: '#112941',
}
export const abyss: Record<TerrainId,string> = {
  'castle-1': tones.sea, 'bridges-1': '#11577c', 'altar-1': '#732f40', 'outpost-1': tones.sea,
}

type Face = Vec[]
type Edge = { a: Vec, b: Vec }
const eps = 1e-9
const side = (a: Vec, b: Vec) => (p: Vec) => (b.x-a.x)*(p.y-a.y) - (b.y-a.y)*(p.x-a.x)

// 依有向邊保留正側。交點由兩端距離直接求出，斜邊和貼角的缺口都不用格點近似。
function clip(face: Face, distance: (p: Vec)=>number): Face {
  const points: Face = []
  for (const [i,a] of face.entries()) {
    const b = face[(i+1) % face.length]!, u = distance(a), v = distance(b)
    if (u >= -eps) points.push(a)
    if (u < -eps && v > eps || u > eps && v < -eps) {
      const t = u / (u-v)
      points.push({ x:a.x+(b.x-a.x)*t, y:a.y+(b.y-a.y)*t })
    }
  }
  return points.length < 3 ? [] : points
}

function cuts(size: Stage) {
  const ring = outline(size)
  return ring.map((a,i) => side(a,ring[(i+1) % ring.length]!))
}

// 每次剪掉下一圈的一條邊，將外側碎片留下。內側才繼續剪，讓預警在切角處不會重疊。
export function warningFaces(faces: Face[], next: Stage) {
  const edges = cuts(next), result: Face[] = []
  for (let face of faces) for (const edge of edges) {
    const outside = clip(face, p => -edge(p))
    if (outside.length) result.push(outside)
    face = clip(face,edge)
    if (!face.length) break
  }
  return result
}

function meterLines(face: Face) {
  const result: Face[] = []
  for (const key of ['x','y'] as const) {
    const values = face.map(p => p[key])
    const lo = Math.ceil(Math.min(...values)), hi = Math.floor(Math.max(...values))
    for (let i=lo;i<=hi;i++) {
      const strip = clip(clip(face,p => p[key]-i+.014),p => i+.014-p[key])
      if (strip.length) result.push(strip)
    }
  }
  return result
}

// 先沿坑邊切格，再對場地輪廓裁切每一格。相鄰同邊方向相反，消去後留下岸線與缺口。
export function surface(size: Stage, holes: readonly Pit[]) {
  const axis = (half: number, points: number[]) =>
    [...new Set([-half, half, ...points.filter(v => Math.abs(v)<half)])].sort((a,b) => a-b)
  const xs = axis(size.x,holes.flatMap(h => [h.left,h.right]))
  const ys = axis(size.y,holes.flatMap(h => [h.top,h.bottom]))
  const bounds = cuts(size), faces: Face[] = [], edges = new Map<string,Edge>()
  // 僅共邊比對容許奈米下的尾差，網格頂點一律採用原交點。
  const key = (p: Vec) => Math.round(p.x/eps)+','+Math.round(p.y/eps)
  for (let i=1;i<xs.length;i++) for (let j=1;j<ys.length;j++) {
    const x=xs[i-1]!, y=ys[j-1]!, u=xs[i]!, v=ys[j]!
    if (holes.some(h => x>=h.left && u<=h.right && y>=h.top && v<=h.bottom)) continue
    let face = [{x,y},{x:u,y},{x:u,y:v},{x,y:v}]
    for (const edge of bounds) face = clip(face,edge)
    if (!face.length) continue
    faces.push(face)
    for (const [k,a] of face.entries()) {
      const b = face[(k+1)%face.length]!
      if (!edges.delete(key(b)+'/'+key(a))) edges.set(key(a)+'/'+key(b),{a,b})
    }
  }
  const shore = [...edges.values()]
  // 外框向內平移，坑口向外擴張，補齊橋頭凹角。黃線全在可走側，外緣恰在物理邊界。
  function stripe(width: number) {
    const margin = warningFaces(faces,{ x:size.x-width, y:size.y-width, tick:size.tick,
      cut:Math.max(0,(size.cut??0)-(2-Math.SQRT2)*width) })
    for (const h of holes) for (const face of faces) {
      const band = clip(clip(face,p=>p.x-h.left+width),p=>h.right+width-p.x)
      const strip = clip(clip(band,p=>p.y-h.top+width),p=>h.bottom+width-p.y)
      if (strip.length) margin.push(strip)
    }
    return margin
  }
  return { faces, shore, grid:faces.flatMap(meterLines), rail:stripe(.19), edge:stripe(.09) }
}

// 牆和圓柱共用一個輪廓。只在端點取半圓，兩側都是連續直線。
export function capsule({a,b,r}: Capsule, inset = 0, half = 16): Face {
  const angle = Math.atan2(b.y-a.y,b.x-a.x), points: Face = []
  const same = a.x === b.x && a.y === b.y
  for (const [i,p] of [a,b].entries()) for (let j=0;j<half+(same?0:1);j++) {
    const t = angle+Math.PI*(.5+i+j/half)
    points.push({x:p.x + (r-inset)*Math.cos(t), y:p.y + (r-inset)*Math.sin(t)})
  }
  return points
}
