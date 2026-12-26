import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshLambertMaterial, Vector3 } from 'three'

export const tau = Math.PI * 2

// 每個可獨立移動或淡出的部分只建一個網格。顏色直接寫在頂點上，保留硬邊及分面。
export class Model {
  positions = []
  colors = []
  palette = new Map()

  tri(a, b, c, paint) {
    let color = this.palette.get(paint)
    if (!color) {
      color = new Color(paint).toArray()
      this.palette.set(paint, color)
    }
    this.positions.push(...a, ...b, ...c)
    this.colors.push(...color, ...color, ...color)
  }

  quad(a, b, c, d, paint) {
    this.tri(a, b, c, paint)
    this.tri(c, d, a, paint)
  }

  // 自下往上疊圓環。規格依序為高度、半徑，以及通往下一環的面色。
  lathe(x, z, rings, n = 16, angle = 0, squash = 1) {
    const at = (a, [h, r]) => [x + r * Math.cos(a), h, z + r * Math.sin(a) * squash]
    for (let j = 0; j < n; j++) {
      const a = angle + tau * j / n, b = angle + tau * (j + 1) / n
      for (let i = 0; i < rings.length - 1; i++) {
        const lo = rings[i], hi = rings[i + 1]
        const paint = Array.isArray(lo[2]) ? lo[2][j % lo[2].length] : lo[2]
        if (hi[1]) this.tri(at(a, lo), at(a, hi), at(b, hi), paint)
        if (lo[1]) this.tri(at(b, hi), at(b, lo), at(a, lo), paint)
      }
    }
  }

  can(x, y, z, r, h, color, top = r, n = 16, angle = 0) {
    const lo = y - h / 2, hi = y + h / 2
    this.lathe(x, z, [[lo, 0, color], [lo, r, color], [hi, top, color], [hi, 0]], n, angle)
  }

  puff(x, y, z, rx, ry, rz, color, n = 8) {
    this.lathe(x, z, [[y - ry, 0, color], [y - ry * .62, rx * .8, color], [y, rx, color],
      [y + ry * .65, rx * .76, color], [y + ry, 0]], n, .35, rz / rx)
  }

  block(x, y, z, w, h, d, color, yaw = 0) {
    const c = Math.cos(yaw), s = Math.sin(yaw)
    const point = (a, b, l) => [x + (a * w * c - b * d * s) / 2, y + h * l / 2, z + (b * d * c + a * w * s) / 2]
    const ring = l => [point(-1, -1, l), point(1, -1, l), point(1, 1, l), point(-1, 1, l)]
    const bottom = ring(-1), top = ring(1)
    this.quad(...bottom, color)
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4
      this.quad(bottom[i], top[i], top[j], bottom[j], color)
    }
    this.quad(...top.reverse(), color)
  }

  // 小徑材僅需要側面，端點嵌進相鄰零件。
  rod(a, b, radius, color, n = 5) {
    const axis = new Vector3().subVectors(new Vector3(...b), new Vector3(...a)).normalize()
    const u = new Vector3().crossVectors(axis, Math.abs(axis.y) > .98 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)).normalize()
    const v = new Vector3().crossVectors(u, axis)
    const at = (p, i) => new Vector3(...p).addScaledVector(u, radius * Math.cos(i * tau / n))
      .addScaledVector(v, radius * Math.sin(i * tau / n)).toArray()
    for (let i = 0; i < n; i++) this.quad(at(a, i), at(b, i), at(b, i + 1), at(a, i + 1), color)
  }

  build(name, material = new MeshLambertMaterial({ vertexColors: true })) {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    g.setAttribute('color', new Float32BufferAttribute(this.colors, 3))
    g.computeVertexNormals()
    const mesh = new Mesh(g, material)
    mesh.name = name
    return mesh
  }
}
