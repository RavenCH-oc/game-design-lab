import {
  BufferGeometry, Color, Float32BufferAttribute, Int16BufferAttribute, Mesh, MeshLambertMaterial,
  Uint16BufferAttribute, Vector3,
} from 'three'

export const tau = Math.PI * 2

// 每個可獨立移動或淡出的部分只建一個網格。顏色直接寫在頂點上，保留硬邊及分面。
export class Model {
  positions = []
  colors = []
  normals = []
  palette = new Map()

  tri(a, b, c, paint) {
    let color = this.palette.get(paint)
    if (!color) {
      color = new Color(paint).toArray().map(n => Math.round(n * 65535))
      this.palette.set(paint, color)
    }
    this.positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2])
    const [red, green, blue] = color
    this.colors.push(red, green, blue, red, green, blue, red, green, blue)
    // 每個三角形共用同一條面法線，儲存為正規化的 16 位元有號整數。
    const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2]
    const u = c[0] - a[0], v = c[1] - a[1], w = c[2] - a[2]
    const nx = y * w - z * v, ny = z * u - x * w, nz = x * v - y * u
    const scale = 32767 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1)
    const dx = Math.round(nx * scale), dy = Math.round(ny * scale), dz = Math.round(nz * scale)
    this.normals.push(dx, dy, dz, dx, dy, dz, dx, dy, dz)
  }

  quad(a, b, c, d, paint) {
    this.tri(a, b, c, paint)
    this.tri(c, d, a, paint)
  }

  // 自下往上疊圓環。規格依序為高度、半徑，以及通往下一環的面色。
  lathe(x, z, rings, n = 16, angle = 0, squash = 1) {
    const column = j => {
      const t = angle + tau * j / n
      const dx = Math.cos(t), dz = Math.sin(t) * squash
      return rings.map(([h, r]) => [x + r * dx, h, z + r * dz])
    }
    const first = column(0)
    let a = first
    for (let j = 0; j < n; j++) {
      const b = j + 1 === n ? first : column(j + 1)
      for (let i = 0; i < rings.length - 1; i++) {
        const lo = rings[i], hi = rings[i + 1]
        const paint = Array.isArray(lo[2]) ? lo[2][j % lo[2].length] : lo[2]
        if (hi[1]) this.tri(a[i], a[i + 1], b[i + 1], paint)
        if (lo[1]) this.tri(b[i + 1], b[i], a[i], paint)
      }
      a = b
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
    const axis = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize()
    const u = new Vector3().crossVectors(axis, Math.abs(axis.y) > .98 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)).normalize()
    const v = new Vector3().crossVectors(u, axis)
    const side = i => {
      const c = radius * Math.cos(i * tau / n), s = radius * Math.sin(i * tau / n)
      const x = u.x * c + v.x * s, y = u.y * c + v.y * s, z = u.z * c + v.z * s
      return [[a[0] + x, a[1] + y, a[2] + z], [b[0] + x, b[1] + y, b[2] + z]]
    }
    const first = side(0)
    let start = first
    for (let i = 1; i <= n; i++) {
      const end = i === n ? first : side(i)
      this.quad(start[0], start[1], end[1], end[0], color)
      start = end
    }
  }

  build(name, material = new MeshLambertMaterial({ vertexColors: true })) {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    g.setAttribute('color', new Uint16BufferAttribute(this.colors, 3, true))
    g.setAttribute('normal', new Int16BufferAttribute(this.normals, 3, true))
    const mesh = new Mesh(g, material)
    mesh.name = name
    return mesh
  }
}
