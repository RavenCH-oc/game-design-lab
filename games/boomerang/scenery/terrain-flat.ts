import { outline, type Capsule, type Stage, type Terrain } from '../core/terrain.ts'
import type { Vec } from '../core/types.ts'
import { abyss, capsule, surface, tones, warningFaces } from './terrain-shape.ts'

function path(context: CanvasRenderingContext2D, faces: Vec[][]) {
  context.beginPath()
  for (const face of faces) {
    if (!face.length) continue
    context.moveTo(face[0]!.x,face[0]!.y)
    for (let i=1;i<face.length;i++) context.lineTo(face[i]!.x,face[i]!.y)
    context.closePath()
  }
}

// 2D 保留平面輪廓，沒有高出地面的牆身。鏢與人永遠繪在此層上方。
export function flatTerrain(context: CanvasRenderingContext2D, map: Terrain, size: Stage, next?: Stage) {
  const shape = surface(size,map.holes,map.id,next)
  function paint(faces: Vec[][], tone: string) {
    path(context,faces)
    context.fillStyle = tone
    context.fill()
  }
  paint([outline(size)],abyss[map.id])
  paint(shape.faces,tones.floor)
  paint(shape.grid,tones.grid)
  if (shape.marks.length) paint(shape.marks,tones.crossing)
  if (next) paint(warningFaces(shape.faces,next),tones.alert+'c9')
  paint(shape.rail,tones.rail)
  paint(shape.edge,tones.edge)
  for (const wall of map.walls) {
    paint([capsule(wall)],tones.base)
    paint([capsule(wall,.06)],tones.lip)
    paint([capsule(wall,.12)],tones.wall)
  }
}

export function markWalls(context: CanvasRenderingContext2D, walls: readonly Capsule[]) {
  path(context,walls.map(wall=>capsule(wall)))
  context.lineWidth = .045
  context.strokeStyle = '#ff006e'
  context.stroke()
}
