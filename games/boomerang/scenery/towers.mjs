import { Group } from 'three'
import { Model, tau } from './model.mjs'

const ivory = 0xfff1cf, navy = 0x263d57, coral = 0xef6040, brass = 0xfab637

function lighthouse(m, high) {
  m.lathe(0, 0, [
    [.14, .86, ivory], [.24, .82, coral], [.61, .7, ivory],
    [.93, .6, coral], [1, .58, navy], [1.02, .7, navy], [1.096, .71, brass], [1.137, .71, ivory],
    [1.15, .48, 0xffb833], [1.24, .48, [0xffe49c, 0xfff7c5, 0xfff7c5, 0xffeb75]],
    [1.46, .48, 0xffd147], [1.51, .48, navy], [1.535, .65, navy], [1.585, .65, 0xbb3934],
    [1.63, .68, [coral, 0xf97341]], [1.87, .21, 0xc34729], [1.904, 0],
  ], 16)
  m.puff(0, 1.91, 0, .115, .119, .115, brass)
  for (let i = 0; i < 8; i++) {
    const a = i * tau / 8
    m.block(.475 * Math.cos(a), 1.335, .475 * Math.sin(a), .08, .39, .063, navy, a)
    if (high && i % 2) {
      m.block(.654 * Math.cos(a), .735, .654 * Math.sin(a), .072, .201, .195, navy, a)
      m.block(.692 * Math.cos(a), .735, .692 * Math.sin(a), .019, .13, .126, 0x5b93a5, a)
    }
  }
}

function mill(m, high) {
  m.lathe(0, 0, [[.15, .82, 0xbc7143], [.33, .78, ivory], [1.14, .59, 0x854b43],
    [1.17, .73, 0xc85038], [1.27, .74, coral], [1.83, .09, brass], [1.87, 0]], 12)
  for (let i = 0; i < 4; i++) {
    const a = i * tau / 4
    m.block(.69 * Math.cos(a), .62, .69 * Math.sin(a), .155, .29, .24, 0x62403c, a)
    if (high) m.block(.79 * Math.cos(a), .62, .79 * Math.sin(a), .049, .19, .12, 0xfecc64, a)
  }
  m.puff(0, 1.85, 0, .1, .135, .1, brass, 6)
  const blades = new Model()
  for (let i = 0; i < 4; i++) {
    const a = i * tau / 4
    const at = (l, w, z) => [.72 * (Math.cos(a) * l - Math.sin(a) * w), .72 * (Math.sin(a) * l + Math.cos(a) * w), z]
    blades.rod(at(0, 0, 0), at(.78, 0, 0), .041, 0x8b4530)
    blades.quad(at(.24, 0, 0), at(.78, 0, 0), at(.72, .22, 0), at(.3, .12, 0), 0xffefb8)
    blades.rod(at(.7, 0, .012), at(.64, .213, .012), .029, coral)
  }
  blades.puff(0, 0, 0, .15, .15, .14, brass)
  const rotor = blades.build('rotor')
  rotor.position.set(0, 1.1, .705)
  return rotor
}

function kiln(m, high) {
  const red = 0xb44530, sand = 0xffbe64
  m.lathe(0, 0, [[.12, .84, red], [.3, .89, 0xe08640], [.44, .9, red],
    [.73, .83, 0x6a3d42], [.79, .85, 0x2c5265], [.93, .81, red], [1.12, .64, sand],
    [1.17, .65, red], [1.21, .71, 0xc8663b], [1.34, .71, 0xffd98c], [1.34, .49, 0x692e3a],
    [1.08, .41, 0xfc651d], [1.09, 0]], 14)
  for (let i = 0; i < 8; i++) {
    const a = tau * i / 8
    m.block(.856 * Math.cos(a), .52, .856 * Math.sin(a), .078, .27, .146, 0x562730, a)
    if (high) m.block(.898 * Math.cos(a), .5, .898 * Math.sin(a), .044, .142, .087, 0xffbc39, a)
  }
  m.can(.07, 1.42, 0, .31, .58, 0xff8526, .02, 7)
  m.can(-.18, 1.35, .15, .15, .42, 0xffd64f, 0, 6)
  m.can(.09, 1.3, .24, .114, .27, 0xffdc5d, 0, 6)
}

function observatory(m, high) {
  m.lathe(0, 0, [[.15, .88, 0x405296], [.51, .77, 0xb9e3ff], [.58, .78, 0x3c3477],
    [.72, .67, 0x60ebec], [.79, .68, 0x503f8d], [.89, .75, brass], [.96, .69, 0x354474], [.95, 0]], 8)
  m.lathe(0, 0, [[.95, .15, [0x739bef, 0x7384e4]], [1.35, .52, [0x55dcf8, 0x90f1f0]],
    [1.67, .46, [0xc8fff5, 0x9fe5ff]], [2.01, 0]], 6, .12)
  if (high) {
    const point = i => [.74 * Math.cos(i * tau / 16), 1.39 + .27 * Math.sin(i * tau / 16), .69 * Math.sin(i * tau / 16)]
    for (let i = 0; i < 16; i++) m.rod(point(i), point(i + 1), .035, brass, 4)
    m.puff(...point(1), .105, .105, .105, 0xffedb5, 6)
  }
}

function drum(m) {
  m.lathe(0, 0, [[.14, .85, 0x679cb0], [.28, .87, 0x38698b], [.73, .84, 0xf3ad4a],
    [.81, .85, 0x263854], [.86, .9, 0x5187a9], [1, .84, 0xe8edd5], [1, .69, navy],
    [1.02, .58, 0x457691], [1.025, 0]], 16)
  m.block(0, 1.028, 0, .66, .035, .14, 0xb0e4de)
}

// 各段 [高度、半徑] 包住塔身。收尖的塔頂不能用柱基半徑外推，否則直式會誤判對岸出生點。
const profiles = {
  'harbor-1': [[.25, .86], [1.14, .71], [1.63, .68], [2.03, .116]],
  'grove-1': [[.35, .82], [1.27, .74], [1.86, .1]],
  'kiln-1': [[.8, .9], [1.34, .71], [1.71, .3]],
  'aurora-1': [[.89, .76], [1.42, .78], [1.67, .46], [2.01, .1]],
  'island-3': [[1, .9]],
}

function coverage(id, depth, across, tilt) {
  if (depth < .2 || across > 1.4) return 0
  const slope = Math.sqrt(1 - tilt * tilt) / tilt
  let inside = 0
  for (const [height, radius] of profiles[id]) {
    const distance = Math.hypot(across, Math.max(0, depth - height * slope))
    inside = Math.max(inside, radius + .45 - distance)
  }
  if (id === 'grove-1') {
    // 風車葉片在塔前方旋轉，沿鏡頭方向偏移 .705 m，投影上緣另算。
    const distance = Math.hypot(across, Math.max(0, (depth + .705) / slope - 1.1))
    inside = Math.max(inside, 1.03 - distance)
  }
  const t = Math.min(1, inside / .53, Math.max(0, (depth - .2) / .42))
  return t * t * (3 - 2 * t)
}

// 圈外實體柱依然會擋鏢。只淡化遮擋的上半部，所有柱基共用場地上的一個不透明網格。
export function createTower(map, position, high, bases) {
  const m = new Model(), root = new Group()
  const make = { 'harbor-1': lighthouse, 'grove-1': mill, 'kiln-1': kiln, 'aurora-1': observatory, 'island-3': drum }
  bases.lathe(position.x, position.y, [[-.47, .47, 0x253353], [-.14, .87, navy], [-.07, .95, navy],
    [.09, .95, brass], [.16, .89, 0x36435a], [.17, 0]], 32)
  const spinner = make[map.id](m, high)
  const shell = m.build('pillar')
  root.add(shell)
  if (spinner) root.add(spinner)
  root.position.set(position.x, 0, position.y)
  root.name = 'cover'
  for (const mesh of root.children) mesh.material.transparent = true
  function update(players, time, portrait, tilt) {
    let shade = 0
    for (const p of players) {
      const dx = p.x - position.x, dz = p.y - position.y
      const depth = portrait ? dx : -dz, across = Math.abs(portrait ? dz : dx)
      shade = Math.max(shade, coverage(map.id, depth, across, tilt))
    }
    for (const mesh of root.children) mesh.material.opacity = 1 - .82 * shade
    if (spinner) {
      root.rotation.y = portrait ? -Math.PI / 2 : 0
      spinner.rotation.z = .32 + (high ? time * .57 : 0)
    }
  }
  return { root, update }
}
