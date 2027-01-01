import { DirectionalLight, HemisphereLight, Scene, WebGLRenderer } from 'three'
import { getMap } from '../core/maps.ts'
import { settings } from '../core/config.ts'
import { createState, snapshot, step } from '../core/engine.ts'
import { canStand } from '../core/recovery.ts'
import { createActor } from '../cast/actors.mjs'
import { createIsland } from '../scenery/island.mjs'
import { actorScale, frameCamera, orthographic, pitch } from '../ui/ortho.mjs'
import { createStage } from '../ui/world3d.mjs'
import { battleFit } from '../ui/projection.ts'
import { lineup } from '../roster.ts'

const canvas = document.createElement('canvas')
const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
const scene = new Scene()
const light = new DirectionalLight(0xfff1cd, 2.25)
light.position.set(-5, 10, 6)
scene.add(light, new HemisphereLight(0xfff9ef, 0xc0c1f4, 1.9))
const board = document.createElement('canvas')
const query = new URLSearchParams(location.search)
const width = board.width = Number(query.get('w'))
const height = board.height = Number(query.get('h'))
const g = board.getContext('2d')
const colors = {
  'harbor-1': ['#90d7f8', '#4daae1'], 'grove-1': ['#9aebec', '#52c7dd'],
  'kiln-1': ['#ffe2ac', '#ef965f'], 'aurora-1': ['#7775cd', '#2a336d'],
  'island-3': ['#8dcbd6', '#568bb9'],
}
const camera = orthographic()
const stats = []
function tile(id, picture, x, y, w, h) {
  const sky = g.createLinearGradient(0, y, 0, y + h)
  sky.addColorStop(0, colors[id][0])
  sky.addColorStop(1, colors[id][1])
  g.fillStyle = sky
  g.fillRect(x, y, w, h)
  g.drawImage(picture, x, y, w, h)
}

// 使用遊戲實際核心與 3D 戰場。只有 HUD 和觸控盤不在此檢視內。
function battle(ids, phone = false) {
  const w = phone ? width : width / 2, h = phone ? height : height / 3
  const picture = document.createElement('canvas')
  const arena = createStage(picture, 'high')
  const camera = phone ? battleFit({ x: 7, y: 95, width: 346, height: 468.2 }, true, true) :
    battleFit({ x: 0, y: 0, width: w, height: h }, false, false)
  for (const [i, id] of (phone ? [ids[0]] : [...ids, ids[0]]).entries()) {
    arena.reset()
    let state = createState(42, 'duel', 'C150', id, i === ids.length ? 4 : 2)
    for (let tick = 0; tick < 35; tick++) {
      const input = {}
      for (const { id: seat, pos } of state.players) {
        const sign = Math.sign(-pos.x)
        const dy = state.players.length === 4 ? (seat === 'A' || seat === 'D' ? 1 : -1) : id === 'aurora-1' ? 0 : -sign
        const dir = { x: sign, y: .02 * dy }
        const action = tick === 20 ? { kind: 'throw', dir } : undefined
        input[seat] = { move: { x: .5 * sign, y: .85 * dy }, aim: dir, action }
      }
      const next = step(state, input)
      state = next.state
      arena.react(snapshot(state), next.events, state.tick * 1000 / 60)
    }
    const view = snapshot(state)
    const options = { direction: view.players[0].face }
    arena.draw({ camera, size: { w, h }, view, options, cast: lineup(), now: state.tick * 1000 / 60, effects: true })
    tile(id, picture, i % 2 * w, Math.floor(i / 2) * h, w, h)
    stats.push([id, state.tick, view.players.map(p => p.blade.phase)])
  }
  arena.dispose()
}

function render(id, x, y, width, height, stage = 0, mode = 'normal', quality = 'high') {
  const portrait = height > width
  const view = getMap(id), island = createIsland(view, quality)
  const size = settings.stages[stage]
  const next = mode === 'warning' ? settings.stages[stage + 1] : undefined
  const w = width, h = height
  renderer.setSize(w, h, false)
  const axes = battleFit({ x: 0, y: 0, width: w, height: h }, portrait, portrait)
  const tilt = pitch(axes)
  frameCamera(camera, axes, { w, h })
  const actors = ['pip', 'bolt'].map((key, i) => {
    const actor = createActor(key, i ? '#ff7266' : '#39ffe0')
    const p = view.pillars[i]
    const hide = mode === 'hide' && !i
    let offset = Math.min(6.5, size.x - 1.26)
    const sign = i ? 1 : -1
    while (offset > 0 && !canStand({ x: offset * sign, y: 0 }, size, id)) offset -= .08
    actor.root.position.set(hide ? p.x + (portrait ? 1.35 : 0) : offset * sign, 0, hide ? p.y - (portrait ? 0 : 1.35) : 0)
    actor.root.rotation.y = (i ? -1 : 1) * Math.PI / 2
    actor.root.scale.setScalar(actorScale(axes))
    actor.pose('idle', 0, .31, true)
    scene.add(actor.root)
    return actor
  })
  const players = actors.map(a => ({ x: a.root.position.x, y: a.root.position.z }))
  if (players.some(p => !canStand(p, size, id))) throw Error('對照角色位置無法站立')
  // 單獨渲染兩位角色，先扣除共用材質等常駐開銷。
  renderer.render(scene, camera)
  const baseline = { ...renderer.info.memory, ...renderer.info.render }
  scene.add(island.root)
  if (mode === 'chips') {
    island.update(settings.stages[stage - 1], size, players, 0, portrait, tilt, true, axes)
    island.update(size, undefined, players, 0, portrait, tilt, true, axes)
  }
  island.update(size, next, players, .16, portrait, tilt, true, axes)
  renderer.render(scene, camera)
  const metrics = renderer.info
  stats.push([id, stage, mode, quality, metrics.render.calls - baseline.calls, metrics.render.triangles - baseline.triangles,
    metrics.memory.geometries - baseline.geometries, metrics.memory.textures - baseline.textures])
  tile(id, canvas, x, y, w, h)
  island.dispose()
  stats.at(-1).push(metrics.memory.geometries - baseline.geometries, metrics.memory.textures - baseline.textures)
  if (metrics.memory.geometries !== baseline.geometries || metrics.memory.textures !== baseline.textures) {
    throw Error('場景切換後的幾何或貼圖數未回到角色基線')
  }
  for (const actor of actors) actor.dispose()
}

const mode = query.get('mode')
const ids = ['harbor-1', 'grove-1', 'kiln-1', 'aurora-1', 'island-3']
if (mode === 'overview') {
  const w = width / 2, h = height / 3
  ;[...ids, ids[0]].forEach((id, i) => render(id, i % 2 * w, Math.floor(i / 2) * h, w, h, i === 5 ? 1 : 0, i === 5 ? 'warning' : 'normal'))
} else if (mode === 'stages') {
  const w = width / 3, h = height / 5
  ids.forEach((id, i) => {
    render(id, 0, i * h, w, h, 2, 'warning')
    render(id, w, i * h, w, h, 3, 'chips')
    render(id, 2 * w, i * h, w, h, 4)
  })
} else if (mode === 'portrait') {
  const w = width / ids.length, h = height / 2
  ids.forEach((id, i) => {
    render(id, i * w, 0, w, h, 0, 'hide')
    render(id, i * w, h, w, h, 1, 'normal', 'low')
  })
} else if (mode === 'battle' || mode === 'phone') {
  battle(ids, mode === 'phone')
} else {
  render(mode, 0, 0, width, height)
}
renderer.dispose()
document.title = JSON.stringify(stats)
document.body.textContent = board.toDataURL('image/webp', .94)
