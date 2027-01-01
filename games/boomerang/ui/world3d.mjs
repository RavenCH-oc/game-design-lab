import {
  CircleGeometry, DirectionalLight, Group, HemisphereLight, Mesh, MeshBasicMaterial,
  RingGeometry, Scene, WebGLRenderer,
} from 'three'
import { createActor, createBlade } from '../cast/actors.mjs'
import { createIsland } from '../scenery/island.mjs'
import { createTerrainScene } from '../scenery/terrain.mjs'
import { spin } from '../core/series.ts'
import { gameInfo } from '../core/config.ts'
import { bounds, warning } from '../core/geometry.ts'
import { getMap } from '../core/maps.ts'
import { colors } from '../roster.ts'
import { planePoint } from './plane.ts'
import { coverPoints, droppedBlade } from './projection.ts'
import { actorScale, frameCamera, orthographic, raiseOnRay, pitch } from './ortho.mjs'
import { runThreshold } from './recap.ts'
import { Motions } from './motion.ts'
import { particles } from './effects.mjs'

const tau = Math.PI * 2

function disc(parent, radius, inside, color, opacity, height) {
  const geometry = inside ? new RingGeometry(inside, radius, 40) : new CircleGeometry(radius, 40)
  const mesh = new Mesh(geometry, new MeshBasicMaterial({
    color, opacity, transparent: opacity < 1, depthWrite: opacity === 1,
  }))
  mesh.rotation.x = -Math.PI / 2
  mesh.position.y = height
  parent.add(mesh)
  return mesh
}

function avatar(id, actor, high, scene) {
  const color = colors[id]
  const rig = createActor(actor, color), blade = createBlade(color)
  const root = new Group(), ground = new Group(), shadow = new Group()
  root.add(ground, rig.root, shadow)
  scene.add(root, blade)
  if (high) disc(shadow, 0.63, 0, '#243547', 0.13, 0.017)
  disc(shadow, 0.43, 0, '#223047', 0.27, 0.019)
  const outline = disc(ground, 0.61, 0.446, '#142b46', 1, 0.022)
  const team = disc(ground, 0.575, 0.48, color, 1, 0.027)
  const charge = disc(ground, 0.72, 0.65, '#ffed7f', 0.9, 0.031)
  const dash = Array.from({ length: high ? 3 : 1 }, () => disc(root, 0.45, 0.36, color, 0.6, 0.052))
  const glow = disc(ground, 0.8, 0.75, '#f7fcff', 0.65, 0.042)
  let moving = false, stopped = -10
  function update(p, motions, win, dead, time, options, axes, effects, tick, series) {
    const { portrait } = axes
    const { pos, stance, blade: b } = p
    const running = Math.hypot(p.vel.x, p.vel.y) > runThreshold
    if (options.marks) stopped = options.marks.stopped[id] ?? -10
    else if (moving && !running) stopped = time
    moving = running
    const { action, progress, dir, held } = motions.sample(p, time, id === 'A' ? options.direction : p.face, stopped, win, dead)
    root.position.set(pos.x, 0, pos.y)
    rig.root.rotation.y = Math.atan2(dir.x, dir.y)
    if (options.previewOnly || win) {
      const yaw = portrait ? -Math.PI / 2 : 0
      rig.root.rotation.y = yaw + (win ? 0.18 : (id === 'A' || id === 'C' ? 0.86 : -0.86))
    }
    root.visible = !dead || progress < 1
    rig.root.scale.setScalar(actorScale(axes, options.previewOnly))
    rig.pose(action, progress, time, held, running)
    ground.visible = shadow.visible = !dead
    // 單機雙人的有效腳圈由共用地面投影繪製，避免模型高度、縮放或抗鋸齒改變外緣。
    const duel = options.edge !== undefined
    outline.visible = team.visible = !duel
    shadow.scale.set(duel ? 0.65 : 1.1, 1, duel ? 0.5 : 0.8)
    shadow.position.set(duel ? 0 : 0.07, 0, duel ? 0 : -0.045)
    charge.visible = !dead && !win && ((!duel && stance?.kind === 'throw') || stance?.kind === 'recall')
    if (charge.visible) {
      charge.material.color.set(action === 'recall' ? '#b867ff' : '#ffde43')
      charge.scale.setScalar(action === 'recall' ? 1.35 - progress * 0.4 : 1 + 0.15 * Math.sin(time * 24))
    }
    glow.visible = effects && (action === 'catch' || action === 'parry' || win || action === 'recall')
    if (glow.visible) {
      const t = win || action === 'recall' ? time * 2 % 1 : progress
      glow.scale.setScalar(0.72 + t * 0.94)
      glow.material.opacity = 1 - t
    }
    dash.forEach((ghost, i) => {
      ghost.visible = effects && !!p.dash && !dead
      if (!ghost.visible) return
      const d = 0.37 * (i + 1)
      ghost.position.set(-p.dash.dir.x * d, 0.2, -p.dash.dir.y * d)
      ghost.material.opacity = 0.54 - i * 0.15
      ghost.scale.setScalar(1 - 0.16 * i)
    })
    blade.visible = !dead && b.phase !== 'held'
    if (blade.visible && b.phase === 'down') {
      const { center, lift } = droppedBlade(axes, b.pos, tick, options.bounces[id])
      raiseOnRay(blade.position, center, 0.21 + lift, axes)
      blade.rotation.y = 0.8 + lift * 1.75
      blade.scale.setScalar(1.41)
    } else if (blade.visible) {
      const phase = spin(b,series)
      const at = options.reading?.owner === id ? options.reading.blade : b.pos
      const height=options.height ?? 0
      raiseOnRay(blade.position, planePoint(at,axes,height), 0.19+height, axes)
      blade.rotation.y = -phase * 0.58
      blade.scale.setScalar(1.17)
    }
  }
  return {
    actor, update,
    reset() { moving = false; stopped = -10 },
    dispose() {
      rig.dispose()
      for (const group of [root, blade]) {
        group.removeFromParent()
        group.traverse(mesh => { mesh.geometry?.dispose(); mesh.material?.dispose() })
      }
    },
  }
}

// 每個戰場有獨立的相機、模型與 GPU 資源。畫面只讀傳入的公開樣本。
export function createStage(canvas, detail) {
  const high = detail === 'high'
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: high, powerPreference: 'low-power' })
  const camera = orthographic(), scene = new Scene()
  const key = new DirectionalLight(0xfff1cd, 2.25)
  key.position.set(-5,10,6)
  scene.add(key, new HemisphereLight(0xfff9ef, 0xc0c1f4, 1.9))
  const fx = particles(scene, high)
  let island, mapId, width = 0, height = 0
  const cast = new Map(), motions = new Motions()
  function reset() {
    for (const avatar of cast.values()) avatar.reset()
    motions.clear()
    fx.clear()
  }
  function react(view, events, now) {
    const time = now / 1000
    motions.observe(view, events, time)
    for (const e of events) {
      const id = e.type === 'end' ? e.result.winner : e.id
      if (!id) continue
      const p = view.players.find(player => player.id === id)
      if (!p) continue
      // 同刻觸柱又彈回時，事件路徑第一點才是撞擊處。已即刻拾回時只播拾取。
      const shore = e.type === 'wall' && events.find(v => v.type === 'shore' && v.id === id)
      const point = e.type === 'wall' ? (shore ? shore.path[0] : p.blade.phase === 'down' ? p.blade.pos : null) : p.pos
      if (point && ['death','end','parry','wall','push','pickup','catch','recalled','land'].includes(e.type)) {
        fx.burst(e.type === 'end' ? 'win' : e.type, point, colors[id], time)
      }
    }
  }
  function draw({ camera: axes, size, view, options, cast: roster, now, effects }) {
    const time = now / 1000
    const pixelRatio = Math.min(high ? 2 : 1, window.devicePixelRatio || 1,
      Math.sqrt((high ? 3_200_000 : 960_000) / (size.w * size.h)))
    const w = Math.max(1, Math.round(size.w * pixelRatio)), h = Math.max(1, Math.round(size.h * pixelRatio))
    if (width !== w || height !== h) {
      renderer.setSize(w, h, false)
      width = w
      height = h
    }
    frameCamera(camera, axes, size)
    const map = getMap(view.mapId)
    if (mapId !== map.id) {
      island?.dispose()
      island = 'walls' in map ? createTerrainScene(map, detail) : createIsland(map, detail)
      scene.background = island.background ?? null
      scene.add(island.root)
      mapId = map.id
    }
    const defeated = p => !!p.dead || !!view.result?.deaths.some(d => d.id === p.id)
    const targets = coverPoints(axes, view.players.filter(p => !defeated(p)), view.tick, options.bounces, options.height,
      'walls' in map ? options.reading : undefined)
    const boundary = bounds(view.tick,view.mapId)
    // 回看定格以指定刻為準。實戰終局不再推進刻數，讓已生成的碎塊隨畫面時間落完。
    const transition = boundary.tick && (!view.result || options.marks) ?
      { previous: bounds(boundary.tick - 1,view.mapId), seconds: (view.tick-boundary.tick)/gameInfo.hz } : undefined
    island.update(boundary, warning(view.tick,view.mapId), targets, time, axes.portrait, pitch(axes), effects, axes, transition)
    for (const [id, actor] of cast) {
      if (actor.actor !== roster[id] || !view.players.some(p => p.id === id)) {
        actor.dispose()
        cast.delete(id)
      }
    }
    for (const p of view.players) {
      if (!cast.has(p.id)) cast.set(p.id, avatar(p.id, roster[p.id], high, scene))
      cast.get(p.id).update(p, motions, view.result?.winner === p.id, defeated(p), time, options, axes, effects, view.tick, view.series)
    }
    fx.paint(time, effects)
    renderer.render(scene, camera)
  }
  return {
    draw, reset, react,
    dispose() {
      for (const item of cast.values()) item.dispose()
      cast.clear()
      island?.dispose()
      fx.dispose()
      reset()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
