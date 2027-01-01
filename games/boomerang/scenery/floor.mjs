import { BufferGeometry, Float32BufferAttribute, Group, InstancedMesh, Mesh, Object3D } from 'three'
import { Model, tau } from './model.mjs'
import { themes } from './paint.mjs'

const edges = (span, cuts) => [...new Set([-span, span, ...cuts.filter(n => Math.abs(n) < span)])].sort((a, b) => a - b)

// 長方坑與縮圈都先切成不重疊的格子。立面取自同一份外邊，不會憑空覆住開口。
export function splitFloor(size, holes) {
  const xs = edges(size.x, holes.flatMap(h => [h.left, h.right]))
  const zs = edges(size.y, holes.flatMap(h => [h.top, h.bottom]))
  const cells = [], sides = []
  const solid = (i, j) => {
    if (i < 0 || i >= xs.length - 1 || j < 0 || j >= zs.length - 1) return false
    const x = (xs[i] + xs[i + 1]) / 2, z = (zs[j] + zs[j + 1]) / 2
    return !holes.some(h => x > h.left && x < h.right && z > h.top && z < h.bottom)
  }
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < zs.length - 1; j++) {
      if (!solid(i, j)) continue
      const l = xs[i], r = xs[i + 1], t = zs[j], b = zs[j + 1]
      cells.push({ l, r, t, b })
      if (!solid(i, j - 1)) sides.push([l, t, r, t, t !== -size.y, b - t])
      if (!solid(i + 1, j)) sides.push([r, t, r, b, r !== size.x, r - l])
      if (!solid(i, j + 1)) sides.push([r, b, l, b, b !== size.y, b - t])
      if (!solid(i - 1, j)) sides.push([l, b, l, t, l !== -size.x, r - l])
    }
  }
  return { cells, sides }
}

function surface(cells, material) {
  const vertices = [], uv = []
  const add = (x, z) => {
    vertices.push(x, 0, z)
    uv.push(.5 + x / 18, .5 - z / 12)
  }
  for (const { l, r, t, b } of cells) {
    add(l, t); add(l, b); add(r, b)
    add(r, b); add(r, t); add(l, t)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  const mesh = new Mesh(geometry, material)
  mesh.name = 'deck'
  return mesh
}

function edgeSpace([x, z, endX, endZ, hole]) {
  const length = Math.hypot(endX - x, endZ - z)
  const u = (endX - x) / length, v = (endZ - z) / length
  return {
    length, hole, yaw: Math.atan2(v, u),
    at: (s, h, d = 0) => [x + s * u - d * v, h, z + s * v + d * u],
  }
}

function lifeRing(m, at, start, high) {
  if (!high) {
    const point = (i, r) => {
      const a = tau * i / 12
      return at(start + r * Math.cos(a), -.53 + r * .85 * Math.sin(a), -.24 + r * .45 * Math.sin(a))
    }
    for (let i = 0; i < 12; i++) {
      m.quad(point(i, .39), point(i, .2), point(i + 1, .2), point(i + 1, .39), i % 3 === 0 ? 0xfff4ce : 0xf25a37)
    }
    return
  }
  const segment = i => {
    const angle = i * tau / 16
    return at(start + .31 * Math.cos(angle), -.52 + .28 * Math.sin(angle), -.23 + .14 * Math.sin(angle))
  }
  for (let i = 0; i < 16; i++) m.rod(segment(i), segment(i + 1), .085, i % 4 < 2 ? 0xf25a37 : 0xfff7d7, 5)
}

function rigging(m, at, end, yaw, high) {
  const n = Math.max(1, Math.round(end / 3))
  const span = (end - .3) / n
  for (let j = 0; j <= n; j++) {
    const x = .15 + j * span
    if (high) {
      m.block(...at(x, -.42, -.042), .205, .58, .09, 0x235064, yaw)
      m.block(...at(x, -.24, -.094), .15, .095, .065, 0xffd170, yaw)
    }
    if (j === n) break
    const count = high ? 6 : 4
    const strand = (k, d = 0) => at(x + k * span / count, -.27 + d - .265 * Math.sin(Math.PI * k / count), -.121)
    for (let i = 0; i < count; i++) {
      if (high) m.rod(strand(i), strand(i + 1), .037, 0xf6c476, 4)
      else m.quad(strand(i), strand(i, .08), strand(i + 1, .08), strand(i + 1), 0xffdb82)
    }
    if (j % 2 === 0) lifeRing(m, at, x + span * .5, high)
    else for (let i = -1; i <= 1; i++) {
      const s = x + span * .5 + .48 * i, y = i ? -.51 : -.555
      const color = [0xffc637, 0xff7049, 0xf6f7df][i + 1]
      m.tri(at(s - .205, y, -.14), at(s + .205, y, -.14), at(s, y - .37, -.205), color)
    }
  }
}

// 靠近場邊才看得到底部斜面；每段共用端點，縮圈換邊界時輪廓不會破洞。
function keel(m, id, len, at, high, yaw) {
  const count = Math.max(1, Math.round(len / 1.32)), theme = themes[id]
  const harbor = id === 'harbor-1'
  function bottom(i) {
    const h = harbor ? .22 * Math.sin(tau * i / (2 * count)) : .18 * Math.sin(i * 4.64 + 3 * len)
    return at(i * len / count, -1.21 - h, .16)
  }
  for (let i = 0; i < count; i++) {
    const w = len / count, s = (i + .5) * w
    const a = at(i * w, -.68), b = at((i + 1) * w, -.68)
    const point = at(s, -.98, .022)
    m.tri(a, b, point, i % 2 ? theme.rock : theme.under)
    m.tri(bottom(i), a, point, theme.rock)
    m.tri(point, b, bottom(i + 1), theme.under)
    m.tri(bottom(i), point, bottom(i + 1), theme.rock)
    if (w < .58) continue
    const variance = Math.sin(i * 3.17 + 3 * len)
    if (id === 'aurora-1') {
      m.can(...at(s, -.89, -.03), 0, .96 + .29 * variance, i % 2 ? 0x84daff : 0xc4ffff, .17, 6)
      if (high) m.can(...at(s + .24, -.74, -.016), 0, .5 - .16 * variance, 0xa2bffc, .088, 5)
    } else if (id === 'grove-1') {
      m.puff(...at(s, -.23, 0), .24, .21, .24, i % 2 ? 0x89bf46 : 0x509553, 6)
      if (high) {
        m.puff(...at(s + .24, -.31, .045), .22, .18, .22, 0x6fa944, 6)
        m.puff(...at(s + .14, -.46, .008), .125, .14, .125, 0x4b8e4c, 5)
      }
    } else if (!harbor) {
      m.block(...at(s, -.36, -.006), .105, .295, .054, theme.under, yaw)
      m.block(...at(s, -.36, -.045), .072, .073, .034, theme.rim, yaw)
    }
  }
  if (harbor && len > 1.4) rigging(m, at, len, yaw, high)
}

function fascia(m, edge, id, high, enclosed) {
  const { length: len, hole, yaw, at } = edgeSpace(edge)
  const theme = themes[id], dark = 0x263750
  function layer(y, depth, bottom, inset, color) {
    m.quad(at(0, bottom, inset), at(0, y, depth), at(len, y, depth), at(len, bottom, inset), color)
  }
  layer(.008, 0, -.09, 0, hole ? 0xff6c33 : theme.rim)
  layer(-.09, 0, -.17, 0, dark)
  if (enclosed) {
    layer(-.17, 0, -.39, 0, 0x523b47)
    layer(-.39, 0, -1.6, 0, 0x1f2236)
  } else {
    layer(-.17, 0, -.51, 0, theme.band)
    layer(-.51, 0, -.61, 0, theme.under)
    layer(-.61, 0, -.68, 0, theme.rim)
    keel(m, id, len, at, high, yaw)
  }
  const inner = hole ? .15 : .18
  m.quad(at(0, .009), at(0, .009, inner), at(len, .009, inner), at(len, .009), hole ? 0x492e38 : theme.under)
  const count = Math.max(1, Math.round(len / (hole ? .38 : .63))), step = len / count
  const stripe = hole ? 0xffbd58 : theme.rim
  for (let i = 0; i < count; i++) {
    const s = i * step, slant = hole ? step * .23 : 0
    m.quad(at(s + .05 * step, .014, .035), at(s + .05 * step + slant, .014, inner - .04),
      at(s + .74 * step, .014, inner - .04), at(s + .74 * step - slant, .014, .035), stripe)
  }
}

export function stage(map, size, deck, high) {
  const { cells, sides } = splitFloor(size, map.holes)
  const platform = new Group(), m = new Model()
  for (const edge of sides) {
    const [x, z, endX, endZ, pit] = edge
    const enclosed = pit && map.holes.some(h =>
      h.left > -size.x && h.right < size.x && h.top > -size.y && h.bottom < size.y &&
      Math.min(x, endX) >= h.left && Math.max(x, endX) <= h.right && Math.min(z, endZ) >= h.top && Math.max(z, endZ) <= h.bottom)
    fascia(m, edge, map.id, high, enclosed)
  }
  platform.add(surface(cells, deck), m.build('rim'))
  return platform
}

function debris(cells, next, paint) {
  // 上漆的切面和深色底面共用一份模具，每塊各自旋轉、下墜。
  const m = new Model()
  const layer = (h, r) => [[-r, h, -.78 * r], [.81 * r, h, -r], [r, h, .61 * r], [-.8 * r, h, r]]
  const bottom = layer(-.39, .38), seam = layer(.18, .5), top = layer(.34, .46)
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    m.quad(bottom[i], seam[i], seam[j], bottom[j], i % 2 ? paint.band : paint.under)
    m.quad(seam[i], top[i], top[j], seam[j], paint.rim)
  }
  m.quad(...bottom, paint.under)
  m.quad(...top.reverse(), paint.band)
  const tracks = []
  for (const { l, r, t, b } of cells) {
    const nx = Math.ceil((r - l) / .82), nz = Math.ceil((b - t) / .82)
    const width = .68 * Math.min((r - l) / nx, (b - t) / nz)
    if (width < .09) continue
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const x = l + (i + .5) * (r - l) / nx, z = t + (j + .5) * (b - t) / nz
      const u = Math.sin(x * 7.3 + z * 9.4), v = Math.cos(x * 5.9 - z * 8.3)
      if (u < -.44) continue
      const vx = Math.abs(x) > next.x ? Math.sign(x) * (1.22 + v * .77) : .45 * v
      const vz = Math.abs(z) > next.y ? Math.sign(z) * (1.07 + u) : .36 * u
      tracks.push({ x, z, u, v, vx, vz, w: width * (.83 + .19 * v), life: .56 + .12 * v })
    }
  }
  const shape = m.build('fragment')
  const root = new InstancedMesh(shape.geometry, shape.material, tracks.length)
  root.name = 'chips'
  // 只在原場地範圍下方播放，個別塊的變換不需要每幀重算群組包圍球。
  root.frustumCulled = false
  const pose = new Object3D()
  function tumble(time) {
    let n = 0
    for (const { x, z, u, v, vx, vz, w, life } of tracks) {
      if (time >= life) continue
      const s = Math.min(1, (life - time) / .21)
      const scale = w * s * s * (3 - 2 * s)
      const height = -.85 + .21 * u - (2.1 + v) * time - .5 * 9.81 * time * time
      pose.position.set(x + vx * time, height, z + vz * time)
      pose.rotation.set(.84 * v + (3 + 4.5 * u) * time, u + v * 3.8 * time, u - v * 5.2 * time)
      pose.scale.set(scale, scale * (.8 + .23 * v), scale)
      pose.updateMatrix()
      root.setMatrixAt(n++, pose.matrix)
    }
    root.count = n
    root.instanceMatrix.needsUpdate = true
  }
  return { root, tumble }
}

function lostSurface(map, size, next) {
  const inner = { left: -next.x, right: next.x, top: -next.y, bottom: next.y }
  return splitFloor(size, [...map.holes, inner])
}

// 倒帶或重連時未必看過預警。可直接由前後邊界還原碎塊，無須重畫舊地板。
export function rebuildDebris(map, previous, size) {
  return debris(lostSurface(map, previous, size).cells, size, themes[map.id])
}

export function fracture(map, size, next, high, material) {
  const { cells, sides } = lostSurface(map, size, next)
  const warning = new Model()
  for (const { l, r, t, b } of cells) {
    warning.quad([l, .016, t], [l, .016, b], [r, .016, b], [r, .016, t], 0xff3c26)
  }
  for (const edge of sides) {
    const [x, z, endX, endZ, , depth] = edge
    if (!(Math.abs(x) === next.x && x === endX || Math.abs(z) === next.y && z === endZ)) continue
    const { length, at } = edgeSpace(edge)
    const pieces = Math.max(1, Math.floor(length / .58))
    for (let i = 0; i < pieces; i++) {
      const s = i * length / pieces, gap = length / pieces
      // 原圖末次預警在坑邊只剩 0.10 m 陸地，亮線可以保留，三角箭頭不可跨入坑中。
      const radius = Math.min(.095, depth)
      warning.quad(at(s, .018), at(s, .018, radius), at(s + gap, .018, radius), at(s + gap, .018), 0xfff68c)
      if (depth >= .34) {
        warning.tri(at(s + .5 * gap, .019, .15), at(s + .21 * gap, .019, .34), at(s + .79 * gap, .019, .34), 0xfff2b0)
      }
    }
  }
  const flash = warning.build('warning', material)
  flash.renderOrder = -1
  return { flash, rubble: high ? debris(cells, next, themes[map.id]) : undefined }
}
