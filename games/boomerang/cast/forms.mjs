// 低多邊形玩具的積木。每個活動關節只建一個帶頂點色的網格。
import { BufferGeometry, Color, Euler, Float32BufferAttribute, Matrix4, Mesh, ShapeUtils,
  Uint8BufferAttribute, Vector2, Vector3 } from 'three'

const pow = (v, p) => Math.sign(v) * Math.abs(v) ** p
const tau = 2 * Math.PI

export function sculpt(parent, material, recipe) {
  const points = [], colors = [], faces = []
  let space = new Matrix4()
  const tint = new Color(), v = new Vector3()
  function vertex(x, y, z, brightness = 1) {
    v.set(x, y, z).applyMatrix4(space)
    points.push(v.x, v.y, v.z)
    for (const c of [tint.r, tint.g, tint.b]) colors.push(Math.round(255 * Math.min(1, c * brightness)))
    return points.length / 3 - 1
  }
  function frame(x, y, z, angles, make) {
    const previous = space
    space = new Matrix4().makeRotationFromEuler(new Euler(...angles)).setPosition(x, y, z).premultiply(previous)
    make()
    space = previous
  }
  // 從下到上列出水平截面 [高、半寬、半深、中心 x、中心 z]。零半徑共用一個端點。
  function loft(color, rings, n = 12, power = 1) {
    tint.set(color)
    let last
    for (const [y, rx, rz, x = 0, z = 0, shade = 1] of rings) {
      const row = []
      for (let i = 0; i < n; i++) {
        const angle = tau * i / n
        row.push(i && !rx && !rz ? row[0] : vertex(
          x + rx * pow(Math.sin(angle), power), y, z + rz * pow(Math.cos(angle), power), shade))
      }
      if (last) for (let i = 0; i < n; i++) {
        const j = (i + 1) % n
        if (last[i] !== last[j]) faces.push(last[i], last[j], row[i])
        if (row[i] !== row[j]) faces.push(last[j], row[j], row[i])
      }
      last = row
    }
  }
  // 沿頭盔同一組截面貼合滾邊，各段共用分界，避免兩顆同心球表面穿插。
  function stripe(color, rings, width, power = 1, relief = .008) {
    tint.set(color)
    const span = 4, widthCount = span + 1
    for (let i = 0; i < rings.length*2-1; i++) {
      const front = i < rings.length
      const [y,rx,rz,x=0,z=0] = rings[front ? i : rings.length*2-2-i]
      for (let j = 0; j <= span; j++) {
        const offset = width * (j*2/span - 1)
        const d = rx ? rz*(1-(Math.abs(offset)/rx)**(2/power))**(power/2)+relief : 0
        const k = vertex(x+offset,y+relief*.5,z+(front ? d : -d))
        if (j && i) faces.push(k-widthCount-1,k-widthCount,k-1,k-widthCount,k,k-1)
      }
    }
  }
  function oval(color, x, y, z, rx, ry, rz, power = 1, n = 12, rows = 8) {
    const rings = []
    for (let i = 0; i <= rows; i++) {
      const a = Math.PI * (i / rows - .5)
      const r = i === 0 || i === rows ? 0 : pow(Math.cos(a), power)
      rings.push([y + ry * pow(Math.sin(a), power), rx * r, rz * r, x, z, .91 + .09 * Math.sin(a)])
    }
    loft(color, rings, n, power)
  }
  // 邊緣做兩道倒角，頂面留平，適合鞋底、手套束帶與頭盔鉚釘。
  function cuff(color, x, y, z, rx, ry, rz, power = 1, n = 12) {
    loft(color, [[y-ry,0,0,x,z], [y-ry,.83*rx,.83*rz,x,z,.75],
      [y-.8*ry,rx,rz,x,z,.85], [y+.7*ry,rx,rz,x,z], [y+ry,.87*rx,.87*rz,x,z],
      [y+ry,0,0,x,z]], n, power)
  }
  function disc(color, x, y, z, rx, ry, depth, power = 1, n = 12) {
    frame(x,y,z,[Math.PI/2,0,0], () => cuff(color,0,0,0,rx,depth,ry,power,n))
  }
  // XY 造型板，以原來的頂點三角化；每個側面保留自己的折線。
  function plate(color, path, z, half = .009) {
    tint.set(color)
    const contour = path.map(([x,y]) => new Vector2(x,y))
    if (ShapeUtils.isClockWise(contour)) contour.reverse()
    const front = contour.map(p => vertex(p.x,p.y,z+half))
    const back = contour.map(p => vertex(p.x,p.y,z-half,.82))
    for (const [a,b,c] of ShapeUtils.triangulateShape(contour, [])) {
      faces.push(front[a],front[b],front[c],back[c],back[b],back[a])
    }
    for (let i = 0; i < contour.length; i++) {
      const a = contour[i], b = contour[(i+1)%contour.length]
      const j = vertex(a.x,a.y,z+half,.96)
      vertex(a.x,a.y,z-half,.65)
      vertex(b.x,b.y,z-half,.65)
      vertex(b.x,b.y,z+half,.96)
      faces.push(j,j+1,j+2,j,j+2,j+3)
    }
  }
  recipe({ frame, loft, oval, cuff, disc, plate, stripe })
  if (!points.length) return
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3))
  geometry.setAttribute('color', new Uint8BufferAttribute(colors, 3, true))
  geometry.setIndex(faces)
  geometry.computeVertexNormals()
  const mesh = new Mesh(geometry, material)
  mesh.name = parent.name + '_mesh'
  mesh.castShadow = true
  parent.add(mesh)
  return mesh
}
