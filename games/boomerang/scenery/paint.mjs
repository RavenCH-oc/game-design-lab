import { CanvasTexture, MeshBasicMaterial, SRGBColorSpace } from 'three'
import { tau } from './model.mjs'

// 競技場的漆面只烘一次，UV 跟隨世界座標。縮圈不會使圖案縮放或左右滑移。
export const themes = {
  'harbor-1': { deck: '#edc489', rim: 0xffefc3, band: 0x2bacb5, under: 0x236282, rock: 0x254262, mark: '#11687b' },
  'grove-1': { deck: '#98ca72', rim: 0xe2ef88, band: 0x5baf68, under: 0x936245, rock: 0x714f4a, mark: '#297960' },
  'kiln-1': { deck: '#e5a57b', rim: 0xffe4ae, band: 0xdb6b43, under: 0x973f3a, rock: 0x512f46, mark: '#853e3b' },
  'aurora-1': { deck: '#838ac1', rim: 0xc8f8ff, band: 0x60bfdd, under: 0x4662b9, rock: 0x363575, mark: '#b0ffff' },
  'island-3': { deck: '#96bbc5', rim: 0xd6f3ff, band: 0x5094b2, under: 0x285778, rock: 0x263b58, mark: '#245974' },
}

// 只在製作圖樣時用固定序列，與比賽種子、判定完全分離。
function noise() {
  let state = 33179
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

function line(g, color, width, ...points) {
  g.beginPath()
  for (const p of points) g.lineTo(...p)
  g.strokeStyle = color
  g.lineWidth = width
  g.stroke()
}

function disk(g, x, y, r, color) {
  g.beginPath()
  g.arc(x, y, r, 0, tau)
  g.fillStyle = color
  g.fill()
}

function outline(g, radius, color, width, start = 0, end = tau) {
  g.beginPath()
  g.arc(0, 0, radius, start, end)
  g.strokeStyle = color
  g.lineWidth = width
  g.stroke()
}

function polygon(g, color, ...points) {
  g.beginPath()
  for (const p of points) g.lineTo(...p)
  g.fillStyle = color
  g.fill()
}

function grain(g, x, y, w, rnd) {
  const knot = rnd() < .33
  const center = x + .48 + rnd() * (w - .98)
  const offset = y + .23 + rnd() * .13
  if (knot) {
    g.beginPath()
    g.ellipse(center, offset, .16, .058, -.07, 0, tau)
    g.strokeStyle = '#9b511636'
    g.lineWidth = .025
    g.stroke()
    line(g, '#ad5b2038', .025, [center - .055, offset], [center + .055, offset])
  }
  for (let i = 0; i < 5; i++) {
    const start = x + .18 + rnd() * .4, end = x + w - rnd() * .7 - .11
    const z = y + .092 + i * .1 + rnd() * .033
    const wave = (rnd() - .5) * .074
    const bend = knot ? Math.sign(z - offset) * .086 : .014
    g.beginPath()
    g.moveTo(start, z)
    g.bezierCurveTo(start + .36, z + wave, center - .28, z - wave, center, z + bend)
    g.bezierCurveTo(center + .31, z - wave, end - .33, z + wave, end, z + wave)
    g.lineWidth = .016 + .015 * rnd()
    g.strokeStyle = i % 2 ? '#fff6c644' : '#9b501626'
    g.stroke()
  }
}

function planks(g, rnd) {
  g.fillStyle = '#95522a'
  g.fillRect(-9, -6, 18, 12)
  const shades = ['#eab875', '#eabb7d', '#ecbf85', '#e3ac70', '#f1c780']
  for (let j = 0; j < 20; j++) {
    const y = j * .6 - 6
    for (let x = -9 - rnd() * 3; x < 9;) {
      const w = 2.5 + rnd() * 1.7
      const shade = shades[Math.floor(shades.length * rnd())]
      const glaze = g.createLinearGradient(0, y, 0, y + .6)
      glaze.addColorStop(0, '#ffe1ac')
      glaze.addColorStop(.13, shade)
      glaze.addColorStop(.81, shade)
      glaze.addColorStop(1, '#cd8b55')
      g.fillStyle = glaze
      g.beginPath()
      g.roundRect(x, y, w - .024, .575, .043)
      g.fill()
      grain(g, x, y, w, rnd)
      for (const t of [.13, .445]) {
        disk(g, x + .122, y + t, .042, '#7547249c')
        disk(g, x + .127, y + t - .008, .025, '#ffd884ce')
        disk(g, x + w - .14, y + t, .032, '#80482388')
      }
      x += w
    }
  }
  for (const side of [-1, 1]) {
    g.save()
    g.scale(side, 1)
    const lane = g.createLinearGradient(5.5, 0, 9, 0)
    lane.addColorStop(0, side < 0 ? '#69eed5ce' : '#ffb1a4d3')
    lane.addColorStop(1, side < 0 ? '#0ebbaccb' : '#fa7566c6')
    polygon(g, lane, [5.21, -6], [9, -6], [9, 6], [5.21, 6], [5.97, 2.6], [5.97, -2.6])
    line(g, side < 0 ? '#05899a85' : '#ba485885', .17, [5.21, -6], [5.97, -2.6], [5.97, 2.6], [5.21, 6])
    line(g, '#fffbddb9', .081, [5.21, -6], [5.97, -2.6], [5.97, 2.6], [5.21, 6])
    g.save()
    g.translate(6.5, 0)
    outline(g, 1.38, '#fffdea98', .051, -1.11, 1.11)
    outline(g, 1.55, '#fffdeaaa', .098, -.49, .49)
    for (const t of [-.79, .79]) {
      disk(g, Math.cos(t) * 1.56, Math.sin(t) * 1.56, .081, '#fffdeaac')
    }
    g.restore()
    for (const y of [-4.35, 4.35]) {
      for (let i = 0; i < 3; i++) {
        const x = 6.56 + i * .48
        line(g, '#fff8debc', .14, [x + .24, y - .36], [x, y], [x + .24, y + .36])
      }
    }
    g.restore()
  }
}

function meadow(g, rnd) {
  for (let x = -9; x < 9; x += 3) {
    g.fillStyle = '#eff6aa2c'
    g.fillRect(x, -6, 1.5, 12)
  }
  for (let i = 0; i < 220; i++) {
    const x = rnd() * 18 - 9, y = rnd() * 12 - 6
    if (Math.hypot(x, y) < 2.25) continue
    line(g, '#37753a44', .035, [x - .06, y - .13], [x, y], [x + .08, y - .09])
    if (i % 4 === 0 && Math.abs(y) > 3) {
      for (let j = 0; j < 5; j++) disk(g, x + Math.sin(tau * j / 5) * .07, y + Math.cos(tau * j / 5) * .07, .052, '#fffcd9d9')
      disk(g, x, y, .05, '#ffbd42')
    }
  }
}

function tiles(g, rnd) {
  g.fillStyle = '#b57458'
  g.fillRect(-9, -6, 18, 12)
  const shades = ['#e9a374', '#eab17e', '#ecad79', '#e6a377']
  for (let j = -6; j < 6; j++) {
    for (let i = -9; i < 9; i++) {
      g.fillStyle = shades[Math.floor(rnd() * shades.length)]
      g.fillRect(i + .014, j + .014, .972, .972)
      g.fillStyle = '#ffdeaa88'
      g.fillRect(i + .02, j + .018, .96, .035)
      if (Math.abs(i + .5) < 8 && Math.abs(j + .5) < 5) continue
      g.save()
      g.translate(i + .5, j + .5)
      g.rotate(Math.PI / 4)
      for (let k = 0; k < 4; k++) {
        g.rotate(Math.PI / 2)
        polygon(g, '#fbd09d', [0, 0], [0, .46], [.23, .23])
        polygon(g, '#c0654b', [0, 0], [0, .46], [-.23, .23])
      }
      disk(g, 0, 0, .085, '#af593f')
      g.restore()
    }
  }
}

function starlight(g, rnd) {
  const glow = g.createRadialGradient(0, 0, 1.2, 0, 0, 10)
  glow.addColorStop(0, '#a3cbeb')
  glow.addColorStop(.5, '#788cc1')
  glow.addColorStop(1, '#65599e')
  g.fillStyle = glow
  g.fillRect(-9, -6, 18, 12)
  for (let i = -15; i <= 15; i += 1.75) {
    for (const d of [-1, 1]) line(g, '#c5feff50', .024, [i - 6, 6 * d], [i + 6, -6 * d])
  }
  for (let i = 0; i < 115; i++) {
    const x = rnd() * 18 - 9, y = rnd() * 12 - 6
    const r = i % 8 ? .024 : .08
    polygon(g, '#d5f8ffab', [x, y - r * 1.65], [x + r, y], [x, y + r * 1.65], [x - r, y])
  }
}

function court(g) {
  for (let i = -9; i <= 9; i++) {
    line(g, '#2c63842d', .024, [i, -6], [i, 6])
    line(g, '#2c63842d', .024, [-9, i], [9, i])
  }
  for (const d of [-1, 1]) {
    g.fillStyle = d < 0 ? '#1bb6b34a' : '#eb77724a'
    g.fillRect(d * 5, -6, d * 4, 12)
  }
}

function pinwheel(g, id, primary, light) {
  const tint = { 'grove-1': '#f6dc72', 'kiln-1': '#cc502a', 'aurora-1': '#6cf1ff' }[id]
  const count = id === 'aurora-1' ? 4 : id === 'kiln-1' ? 6 : 5
  for (let j = 0; j < count; j++) {
    g.rotate(tau / count)
    if (id === 'aurora-1') {
      polygon(g, primary, [0, -1.29], [.39, -.51], [0, -.17], [-.39, -.51])
      polygon(g, light, [0, -1.09], [.24, -.53], [0, -.3])
      polygon(g, tint, [0, -1.09], [-.24, -.53], [0, -.3])
    } else {
      g.beginPath()
      g.moveTo(0, -.2)
      g.bezierCurveTo(-.39, -.48, -.52, -.95, .17, -1.23)
      g.bezierCurveTo(.19, -.94, .64, -.52, 0, -.2)
      g.fillStyle = primary
      g.fill()
      g.beginPath()
      g.moveTo(.115, -1.08)
      g.quadraticCurveTo(-.44, -.79, -.04, -.37)
      g.quadraticCurveTo(-.05, -.69, .115, -1.08)
      g.fillStyle = light
      g.fill()
      g.beginPath()
      g.moveTo(.12, -.96)
      g.quadraticCurveTo(.35, -.58, .07, -.43)
      g.fillStyle = tint
      g.fill()
    }
  }
  disk(g, 0, 0, .29, primary)
  disk(g, 0, 0, .18, tint)
}

function crest(g) {
  const teal = '#146477', ivory = '#fffbe2'
  disk(g, 0, 0, 1.3, '#ffe2aac9')
  for (let i = 0; i < 16; i++) {
    g.rotate(tau / 16)
    line(g, i % 2 ? teal : ivory, .055, [0, 1.38], [0, 1.56])
  }
  for (let i = 0; i < 2; i++) {
    g.rotate(Math.PI)
    g.beginPath()
    g.moveTo(-1.05, .18)
    g.quadraticCurveTo(-.98, -.18, -.27, -1.03)
    g.quadraticCurveTo(-.19, -1.18, 0, -1.12)
    g.quadraticCurveTo(.61, -.98, .77, -.48)
    g.quadraticCurveTo(.74, -.38, .59, -.43)
    g.lineTo(.01, -.62)
    g.lineTo(-.9, .25)
    g.quadraticCurveTo(-1.02, .33, -1.05, .18)
    g.fillStyle = i ? '#26aead' : '#f87951'
    g.fill()
    g.lineJoin = 'round'
    g.lineWidth = .083
    g.strokeStyle = teal
    g.stroke()
    line(g, ivory, .082, [-.74, -.26], [-.6, -.12])
    line(g, ivory, .082, [.49, -.82], [.38, -.57])
  }
  polygon(g, teal, [0, -.44], [.14, -.15], [.5, 0], [.14, .15], [0, .44], [-.14, .15], [-.5, 0], [-.14, -.15])
  disk(g, 0, 0, .108, ivory)
}

function insignia(g, id, mark) {
  const ice = id === 'aurora-1'
  const primary = ice ? '#414379' : mark
  const light = ice ? '#ceffff' : '#fff5db'
  const r = id === 'island-3' ? 1.42 : 1.66
  g.save()
  g.globalAlpha = .61
  g.setLineDash([.21, .26])
  for (const d of [-1, 1]) line(g, light, .06, [0, d * (r + .24)], [0, d * 5.6])
  g.setLineDash([])
  disk(g, 0, 0, r - .16, primary + '35')
  outline(g, r, light, .067)
  outline(g, r - .15, primary, .09)
  for (let j = 0; j < 8; j++) {
    g.rotate(tau / 8)
    polygon(g, j % 2 ? primary : light, [-.09, r - .01], [.09, r - .01], [0, r + .15])
  }
  if (id === 'harbor-1') crest(g)
  else if (id !== 'island-3') pinwheel(g, id, primary, light)
  else {
    for (let j = 0; j < 2; j++) {
      g.rotate(Math.PI)
      polygon(g, primary, [-.97, -.27], [-.05, -.99], [.8, -.57], [-.07, -.51])
      polygon(g, light, [-.88, -.29], [-.08, -.77], [.62, -.58], [-.1, -.57])
    }
    disk(g, 0, 0, .185, primary)
    disk(g, 0, 0, .095, light)
  }
  g.restore()
}

export function deckMaterial(map, high) {
  const paint = themes[map.id]
  const canvas = globalThis.document?.createElement('canvas')
  if (!canvas) return new MeshBasicMaterial({ color: paint.deck })
  canvas.width = high ? 1536 : 768
  canvas.height = high ? 1024 : 512
  const g = canvas.getContext('2d')
  g.translate(canvas.width / 2, canvas.height / 2)
  g.scale(canvas.width / 18, canvas.height / 12)
  g.fillStyle = paint.deck
  g.fillRect(-9, -6, 18, 12)
  const draw = { 'harbor-1': planks, 'grove-1': meadow, 'kiln-1': tiles, 'aurora-1': starlight, 'island-3': court }
  draw[map.id](g, noise())
  // 光從主燈那側掠過；邊緣收暗讓前景 HUD 與鏢身保持對比。
  const wash = g.createRadialGradient(-2, 1, 1, 0, 0, 10.5)
  wash.addColorStop(0, '#fff7c830')
  wash.addColorStop(.52, '#ffe7b10a')
  wash.addColorStop(1, '#43344c2d')
  g.fillStyle = wash
  g.fillRect(-9, -6, 18, 12)
  insignia(g, map.id, paint.mark)
  for (const p of map.pillars) {
    g.save()
    g.translate(p.x, p.y)
    const shade = g.createRadialGradient(0, 0, .72, .34, -.38, 1.3)
    shade.addColorStop(0, '#1523429c')
    shade.addColorStop(.56, '#15234246')
    shade.addColorStop(1, '#15234200')
    disk(g, 0, 0, 2, shade)
    outline(g, .98, '#202544a6', .09)
    outline(g, 1.09, '#fff9e6ac', .043)
    g.restore()
  }
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = high ? 4 : 1
  return new MeshBasicMaterial({ map: texture, toneMapped: false })
}
