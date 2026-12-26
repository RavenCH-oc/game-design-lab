import { Group } from 'three'
import { Model, tau } from './model.mjs'

// 遠景全在島面以下，不用遊戲座標推進。留出頭頂與腳下空間，讓窄螢幕看得清邊界。
function clouds(m, x, z, r, shade, light) {
  const y = -.18
  m.puff(x, y, z, 1.9 * r, .51 * r, .81 * r, shade)
  m.puff(x - .59 * r, y + .18, z - .25, .87 * r, .9 * r, .76 * r, light)
  m.puff(x + .36 * r, y + .2, z, .87 * r, .68 * r, .79 * r, light)
  m.puff(x + 1.11 * r, y + .09, z + .09, .56 * r, .46 * r, .6 * r, light)
  m.puff(x - 1.28 * r, y + .06, z + .16, .61 * r, .46 * r, .6 * r, light)
  m.puff(x + 2.15 * r, y, z + .22, .32 * r, .21 * r, .27 * r, shade, 6)
}

function regatta(m, x, z) {
  m.lathe(x, z, [[-.26, .54, 0x376b8c], [-.12, .82, 0x4895b7], [.01, .9, 0xffd59c],
    [.08, .88, 0xfed394], [.08, .72, 0x9e664a], [.08, 0]], 10, 0, .41)
  m.can(x, .59, z, .033, 1.37, 0x805e51, .028, 5)
  m.tri([x, .21, z], [x, 1.13, z], [x - .67, .19, z + .12], 0xffffdf)
  m.quad([x, .44, z + .01], [x, .67, z + .01], [x - .32, .67, z + .1], [x - .49, .43, z + .13], 0xff7e53)
  m.tri([x + .07, .19, z], [x + .72, .22, z + .07], [x + .07, 1.03, z], 0xff9a6a)
  m.tri([x, 1.17, z], [x + .45, 1.22, z], [x, 1.32, z], 0xffca38)
  for (let i = 0; i < 3; i++) m.puff(x - 1.06 - i * .39, -.15, z, .22 - .04 * i, .065, .077, 0xc5f9ff, 6)
}

function satellite(m, x, z, id) {
  m.lathe(x, z, [[-.97, .22, 0x5a6584], [-.44, .73, 0x707ca4], [-.21, .88, 0x8cd5b3], [-.09, .87, 0xbadf9c], [-.09, 0]], 7)
  if (id === 'grove-1') {
    for (const n of [-1, 0, 1]) {
      m.can(x + .45 * n, .19, z, .076, .55, 0xb08b66, .076, 5)
      m.puff(x + .45 * n, n ? .52 : .92, z, .4, .59, .39, n ? 0x5bbe95 : 0x9dd478, 7)
    }
  } else if (id === 'aurora-1') {
    for (const n of [-1, 0, 1]) {
      m.can(x + .41 * n, n ? .22 : .45, z, .33, n ? .7 : 1.24, n ? 0x94daff : 0xbddaff, 0, 5)
    }
  } else {
    m.block(x, .18, z, .81, .55, .7, 0xffe7be)
    m.can(x, .66, z, .79, .56, 0xe18a61, 0, 4, Math.PI / 4)
    m.block(x, .1, z + .35, .23, .38, .04, 0x90695c)
  }
}

export function createSky(map, high) {
  const root = new Group()
  const strata = new Model(), fleet = new Model()
  const [shade, light] = {
    'harbor-1': [0x9ed6f4, 0xe4f8ff], 'grove-1': [0x9ce1e5, 0xf2ffed],
    'kiln-1': [0xffb085, 0xffe9ca], 'aurora-1': [0x9395dc, 0xc7ccf5], 'island-3': [0x99c2d2, 0xdff7fd],
  }[map.id]
  for (const sign of [-1, 1]) {
    if (!high) {
      for (const [x, z] of [[-3.6, 8.8], [10.9, 4.1], [-7.4, -1.8]]) {
        strata.puff(x * sign, -.37, z * sign, 1.89, .49, .82, shade, 6)
        strata.puff(x * sign - .5, -.08, z * sign, .87, .71, .6, light, 6)
        strata.puff(x * sign + .66, -.15, z * sign, .77, .54, .62, light, 6)
      }
      continue
    }
    for (const [x, z, r] of [[-.25, -8.64, .96], [6.8, -7.58, 1.02], [10.58, -4.4, .92],
      [11.24, 4.78, 1.13], [15.5, -1, 1.3], [-6.5, 1.09, .66]]) {
      clouds(strata, x * sign, z * sign, r, shade, light)
    }
    for (let i = 0; i < 5; i++) {
      const a = i * tau / 5 + .3, x = Math.cos(a) * 11.2 * sign, z = Math.sin(a) * 8.5 * sign
      strata.puff(x, -.54, z, .29, .17, .23, light, 6)
    }
    if (map.id === 'harbor-1') regatta(fleet, -9.8 * sign, .8 * sign)
    else satellite(fleet, -9.78 * sign, .88 * sign, map.id)
  }
  const cloudBank = strata.build('clouds'), props = high && fleet.build('sky')
  root.add(cloudBank)
  if (props) root.add(props)
  let racers
  if (high && map.id === 'harbor-1') {
    const boats = new Model()
    for (const x of [-14, 0, 14]) regatta(boats, x, 0)
    racers = boats.build('racers')
    root.add(racers)
  }
  const depth = 4.5
  function update(time, portrait, tilt) {
    const shift = depth * Math.sqrt(1 - tilt * tilt) / tilt
    root.position.set(portrait ? shift : 0, -depth, portrait ? 0 : -shift)
    if (!props) return
    cloudBank.position.x = .68 * Math.sin(time * .16)
    cloudBank.position.z = .22 * Math.cos(time * .22)
    const drift = .64 * Math.sin(time * .24)
    props.position.set(portrait ? drift : 0, .11 * Math.sin(time * .95), portrait ? 0 : drift)
    props.rotation.y = portrait ? -Math.PI / 2 : 0
    props.scale.setScalar(portrait ? .715 : 1)
    if (racers) {
      const run = (time * .62 + 1.65) % 14 - 7
      racers.position.set(portrait ? 9.62 : run, -.05 + .075 * Math.sin(time * .92), portrait ? run : -6.46)
      racers.rotation.y = portrait ? -Math.PI / 2 : 0
      racers.scale.set(1, .8, .85)
    }
  }
  return { root, update }
}
