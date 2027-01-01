import { Color, Group, MeshBasicMaterial } from 'three'
import { outline } from '../core/terrain.ts'
import { Model } from './model.mjs'
import { abyss, capsule, surface, tones, warningFaces } from './terrain-shape.ts'

const above = (p,h) => [p.x,h,p.y]
const height = .92

function top(model, faces, h, tone) {
  for (const face of faces) for (let i=2;i<face.length;i++) {
    model.tri(above(face[0],h),above(face[i],h),above(face[i-1],h),tone)
  }
}

function platform(map, size, shape) {
  const model = new Model()
  top(model,[outline(size)],-.53,abyss[map.id])
  for (const {a,b} of shape.shore) {
    model.quad(above(a,-.53),above(a,-.16),above(b,-.16),above(b,-.53),tones.rail)
    model.quad(above(a,-.16),above(a,0),above(b,0),above(b,-.16),tones.cliff)
  }
  top(model,shape.faces,0,tones.floor)
  top(model,shape.grid,.001,tones.grid)
  top(model,shape.marks,.0015,tones.crossing)
  top(model,shape.rail,.003,tones.rail)
  top(model,shape.edge,.004,tones.edge)
  return model
}

function shell(model, wall, segments, bands, cap) {
  let base
  for (const [h,inset,tone] of bands) {
    const ring = capsule(wall,inset,segments).map(p=>above(p,h))
    if (base) for (let i=0;i<ring.length;i++) {
      const j = (i+1) % ring.length
      model.quad(base[i],ring[i],ring[j],base[j],tone)
    }
    base = ring
  }
  const [h,inset] = bands.at(-1)
  top(model,[capsule(wall,inset,segments)],h,cap)
}

const clamp = n => Math.max(0,Math.min(1,n))

// 膠囊沿鏡頭後方投影成一條有厚度的帶。求目標到「整條軸線 × 高度」的最近距離，
// 可能落在底、頂或兩者之間。這也涵蓋斜牆的中段及退化為單點的圓柱。
function cover(wall, p, portrait, lift) {
  const {a,b,r} = wall
  const x = portrait ? a.y-p.y : a.x-p.x, y = portrait ? p.x-a.x : a.y-p.y
  const dx = portrait ? b.y-a.y : b.x-a.x, dy = portrait ? a.x-b.x : b.y-a.y
  const length2 = dx*dx+dy*dy
  const closest = z => length2 ? clamp(-(x*dx+(y-z)*dy)/length2) : 0
  const distance = t => Math.hypot(x+t*dx,Math.max(0,-y-t*dy,y+t*dy-lift))
  const base = closest(0)
  if (y+base*dy<0 && distance(base)>r) return 0
  const d = Math.min(distance(base),distance(closest(lift)),distance(dx ? clamp(-x/dx) : 0))
  const amount = clamp((r+.34-d)/.34)
  return amount*amount*(3-2*amount)
}

// 地板和預警隨刻數替換。實體牆不跟著裁切，淡化上層時保留完整的不透明碰撞輪廓。
export function createTerrainScene(map, detail = 'high') {
  const root = new Group(), bases = new Model(), segments = detail==='high' ? 16 : 10
  const flat = new MeshBasicMaterial({vertexColors:true})
  const flash = new MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false})
  root.name = map.id
  const covers = map.walls.map(wall => {
    shell(bases,wall,segments,[[-.53,0],[.026,0,tones.base],[.032,.032,tones.lip]],tones.base)
    const body = new Model()
    shell(body,wall,segments,[[.032,.032],[height-.045,.032,tones.wall],
      [height,.068,tones.lip],[height,.115,tones.lip]],tones.wall)
    const mesh = body.build('cover')
    mesh.material.transparent = true
    mesh.material.depthWrite = false
    root.add(mesh)
    return mesh
  })
  if (map.walls.length) root.add(bases.build('bases',flat))

  let deck, shape, warning, phase, alerted, disposed = false
  function release(mesh) {
    mesh?.removeFromParent()
    mesh?.geometry.dispose()
  }
  function update(size, next, targets, time, portrait, tilt=.74, motion=true) {
    if (disposed) return
    if (phase !== size.tick || (map.id==='sky-1' && alerted !== next?.tick)) {
      release(deck)
      phase = size.tick
      shape = surface(size,map.holes,map.id,next)
      deck = platform(map,size,shape).build('deck',flat)
      root.add(deck)
    }
    if (alerted !== next?.tick) {
      release(warning)
      warning = undefined
      alerted = next?.tick
      if (next) {
        const model = new Model()
        top(model,warningFaces(shape.faces,next),.002,tones.alert)
        warning = model.build('warning',flash)
        warning.renderOrder = -1
        root.add(warning)
      }
    }
    flash.opacity = .79 + (motion ? .1*Math.sin(12*time) : 0)
    const lift = height*Math.sqrt(1-tilt*tilt)/tilt
    for (const [i,mesh] of covers.entries()) {
      let fade = 0
      for (const p of targets) fade = Math.max(fade,cover(map.walls[i],p,portrait,lift))
      mesh.material.opacity = 1-.82*fade
    }
  }
  function dispose() {
    if (disposed) return
    disposed = true
    root.removeFromParent()
    root.traverse(node => node.geometry?.dispose())
    for (const mesh of covers) mesh.material.dispose()
    flat.dispose()
    flash.dispose()
  }
  return { root, background:new Color(tones.sea), update, dispose }
}
