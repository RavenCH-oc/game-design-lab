import { Group, InstancedMesh, Object3D } from 'three'
import { Model } from './model.mjs'

// 遠景全在島面以下，不用遊戲座標推進。留出頭頂與腳下空間，讓窄螢幕看得清邊界。
function clouds(high, shade, light) {
  const m = new Model()
  if (high) {
    m.puff(0, -.18, 0, 1.9, .51, .81, shade)
    m.puff(-.59, 0, -.25, .87, .9, .76, light)
    m.puff(.36, .02, 0, .87, .68, .79, light)
    m.puff(1.11, -.09, .09, .56, .46, .6, light)
    m.puff(-1.28, -.12, .16, .61, .46, .6, light)
    m.puff(2.15, -.18, .22, .32, .21, .27, shade, 6)
  } else {
    m.puff(0, -.37, 0, 1.89, .49, .82, shade, 6)
    m.puff(-.5, -.08, 0, .87, .71, .6, light, 6)
    m.puff(.66, -.15, 0, .77, .54, .62, light, 6)
  }
  const anchors = high ? [[-.25, -8.64, .96], [6.8, -7.58, 1.02], [10.58, -4.4, .92],
    [11.24, 4.78, 1.13], [15.5, -1, 1.3], [-6.5, 1.09, .66]] :
    [[-3.6, 8.8, 1], [10.9, 4.1, .84], [-7.4, -1.8, .72]]
  const shape = m.build('cloud')
  const root = new InstancedMesh(shape.geometry, shape.material, 2 * anchors.length)
  root.name = 'clouds'
  const pose = new Object3D()
  let previous
  // 轉向時保留每團雲的位置，僅把自身較寬的一面朝向鏡頭。
  function orient(portrait) {
    if (previous === portrait) return
    previous = portrait
    let i = 0
    for (const sign of [-1, 1]) for (const [x, z, r] of anchors) {
      pose.position.set(x * sign, 0, z * sign)
      pose.rotation.y = (portrait ? -Math.PI / 2 : 0) + .095 * Math.cos(i * 2.3)
      pose.scale.set(r, .99 * r + .08 * Math.sin(i * 5), r)
      pose.updateMatrix()
      root.setMatrixAt(i++, pose.matrix)
    }
    root.instanceMatrix.needsUpdate = true
    root.computeBoundingSphere()
  }
  return { root, orient }
}

function regatta(m, x, z, wake = true) {
  m.lathe(x, z, [[-.26, .54, 0x376b8c], [-.12, .82, 0x4895b7], [.01, .9, 0xffd59c],
    [.08, .88, 0xfed394], [.08, .72, 0x9e664a], [.08, 0]], 10, 0, .41)
  m.can(x, .59, z, .033, 1.37, 0x805e51, .028, 5)
  m.tri([x, .21, z], [x, 1.13, z], [x - .67, .19, z + .12], 0xffffdf)
  m.quad([x, .44, z + .01], [x, .67, z + .01], [x - .32, .67, z + .1], [x - .49, .43, z + .13], 0xff7e53)
  m.tri([x + .07, .19, z], [x + .72, .22, z + .07], [x + .07, 1.03, z], 0xff9a6a)
  m.tri([x, 1.17, z], [x + .45, 1.22, z], [x, 1.32, z], 0xffca38)
  if (wake) for (let i = 0; i < 3; i++) m.puff(x - 1.06 - i * .39, -.15, z, .22 - .04 * i, .065, .077, 0xc5f9ff, 6)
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

// 橫式把道具放在兩側。直式改用島下方空間，不擠進操控區或左右窄縫。
function ornaments(id) {
  const fleet = new Model()
  if (id === 'harbor-1') regatta(fleet, 0, 0, false)
  else satellite(fleet, 0, 0, id)
  const shape = fleet.build('satellite')
  const root = new InstancedMesh(shape.geometry, shape.material, 2)
  root.name = 'sky'
  const pose = new Object3D()
  let prev, previousMargin
  function orient(portrait, visible) {
    const margin = Math.min(3.6, visible - (portrait ? 9.75 : 9))
    if (prev === portrait && previousMargin === margin) return
    prev = portrait
    previousMargin = margin
    root.visible = margin > .55
    if (!root.visible) return
    const radius = Math.min(1, .41 * margin)
    for (let i = 0; i < 2; i++) {
      const sign = i ? 1 : -1
      if (portrait) pose.position.set(-9.75 - margin * .5, 0, 3.28 * sign)
      else pose.position.set((9 + margin * .5) * sign, 0, -.72 * sign)
      pose.rotation.y = portrait ? -Math.PI / 2 : 0
      pose.scale.setScalar(radius)
      pose.updateMatrix()
      root.setMatrixAt(i, pose.matrix)
    }
    root.instanceMatrix.needsUpdate = true
    root.computeBoundingSphere()
  }
  return { root, orient }
}

export function createSky(map, high) {
  const root = new Group()
  const [shade, light] = {
    'harbor-1': [0x9ed6f4, 0xe4f8ff], 'grove-1': [0x9ce1e5, 0xf2ffed],
    'kiln-1': [0xffb085, 0xffe9ca], 'aurora-1': [0x9395dc, 0xc7ccf5], 'island-3': [0x99c2d2, 0xdff7fd],
  }[map.id]
  const cloudBank = clouds(high, shade, light), props = high && ornaments(map.id)
  root.add(cloudBank.root)
  if (props) root.add(props.root)
  let racers
  if (map.id === 'harbor-1') {
    const boats = new Model()
    for (const x of high ? [-14, 0, 14] : [0]) regatta(boats, x, 0)
    racers = boats.build('racers')
    root.add(racers)
  }
  const depth = 4.5
  function update(time, portrait, tilt, axes) {
    const shift = depth * Math.sqrt(1 - tilt * tilt) / tilt
    root.position.set(portrait ? shift : 0, -depth, portrait ? 0 : -shift)
    cloudBank.orient(portrait)
    // 把雲層沿視線再降一層，避免船帆與雲團模型相交。
    cloudBank.root.position.set(portrait ? .4 * shift : 0, -.4 * depth, portrait ? 0 : -.4 * shift)
    if (props) {
      const clearance = !axes ? 11.3 : portrait ? (axes.area.y + axes.area.height - axes.origin.y) / axes.zoom :
        axes.area.width / (2 * axes.zoom)
      props.orient(portrait, clearance)
      cloudBank.root.position.x += .68 * Math.sin(time * .16)
      cloudBank.root.position.z += .22 * Math.cos(time * .22)
      props.root.position.set(0, .055 * Math.sin(time * .95), .39 * Math.sin(time * .24))
    }
    if (racers) {
      const edge = portrait ? 9 : 6
      const above = axes ? (axes.origin.y - axes.area.y) / (axes.zoom * (portrait ? 1 : axes.tilt)) : edge + 2
      const scale = Math.max(0, Math.min(high ? 1 : .8, (above - edge - .14) / 1.66))
      racers.visible = scale > .3
      const distance = edge + .12 + .54 * scale
      const run = high ? (time * .62 + 1.65) % 14 - 7 : -4.6
      racers.position.set(portrait ? distance : run, high ? scale * .07 * Math.sin(time * .92) : 0, portrait ? run : -distance)
      racers.rotation.y = portrait ? -Math.PI / 2 : 0
      racers.scale.set(scale, .8 * scale, .85 * scale)
    }
  }
  return { root, update }
}
