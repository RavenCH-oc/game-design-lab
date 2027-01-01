import { DirectionalLight, HemisphereLight, REVISION, Scene, WebGLRenderer } from 'three'
import { getMap, mapIds } from '../core/maps.ts'
import { settings } from '../core/config.ts'
import { createIsland } from '../scenery/island.mjs'
import { battleFit } from '../ui/projection.ts'
import { frameCamera, orthographic, pitch } from '../ui/ortho.mjs'
import { reference } from './scenery-codec.mjs'

// 只送場景與固定燈光，不混入角色、武器、音效或 HUD。兩組沿用實際遊戲的投影與抗鋸齒設定。
const orientations = [
  { w: 1280, h: 720, portrait: false, area: { x: 0, y: 0, width: 1280, height: 720 } },
  { w: 360, h: 740, portrait: true, area: { x: 7, y: 95, width: 346, height: 468.2 } },
]
const updates = 240
const mode = new URLSearchParams(location.search).get('mode')
const positions = [{ x: -1, y: -.4 }, { x: 1, y: .4 }]
const names = ['first', 'steady']
for (let i = 1; i < settings.stages.length; i++) names.push('warning' + i, 'drop' + i, 'steady' + i)
const rounded = n => Number(n.toFixed(4))
const now = () => performance.now()

// 只算目前可達的模型屬性和實例矩陣。貼圖另列像素，不把它們混稱為 GPU 實際用量。
function inventory(root) {
  let bytes = 0, pixels = 0
  root.traverse(node => {
    if (!node.isMesh) return
    for (const attr of Object.values(node.geometry.attributes)) bytes += attr.array.byteLength
    if (node.isInstancedMesh) bytes += node.instanceMatrix.array.byteLength
    const image = node.material.map?.image
    if (image) pixels += image.width * image.height
  })
  return { bytes, pixels }
}

function measure(quality, spec) {
  const { w, h, portrait, area } = spec
  const renderer = new WebGLRenderer({ alpha: true, antialias: quality === 'high', powerPreference: 'low-power' })
  renderer.setSize(w, h, false)
  const axes = battleFit(area, portrait, portrait)
  const tilt = pitch(axes)
  const camera = orthographic(), scene = new Scene()
  frameCamera(camera, axes, { w, h })
  const light = new DirectionalLight(0xfff1cd, 2.25)
  light.position.set(-5, 10, 6)
  scene.add(light, new HemisphereLight(0xfff9ef, 0xc0c1f4, 1.9))
  const gl = renderer.getContext(), pixel = new Uint8Array(4)
  const info = renderer.info
  const memory = () => [info.memory.geometries, info.memory.textures, info.programs.length]
  const readback = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
  renderer.render(scene, camera)
  readback()
  const start = memory()
  function one(id, round) {
    const map = getMap(id)
    const t = now()
    const island = createIsland(map, quality)
    scene.add(island.root)
    const createMs = rounded(now() - t)
    const frames = []
    let time = 0
    function frame(stage, warning, count, extra = false) {
      const size = settings.stages[stage]
      const next = warning ? settings.stages[stage + 1] : undefined
      const a = now()
      for (let j = 0; j < count; j++) {
        time += 1 / 60
        island.update(size, next, positions, time, portrait, tilt, true, axes)
      }
      const b = now()
      if (frames.length === 0 && mode === 'profile-solid') {
        const material = island.root.getObjectByName('deck').material
        material.map.dispose()
        material.map = null
      }
      renderer.render(scene, camera)
      const c = now()
      readback()
      const d = now()
      if (info.render.calls > (extra ? 11 : 10)) throw Error(id + ' 場景繪製超過預算')
      if (gl.getError() !== gl.NO_ERROR) throw Error(id + ' WebGL 出錯')
      frames.push([rounded(b - a), rounded(c - b), rounded(d - c), info.render.calls, info.render.triangles, ...memory()])
    }
    frame(0, false, 1)
    const model = inventory(island.root)
    if (mode === 'profile-check') {
      const material = island.root.getObjectByName('deck').material
      const encoded = material.map
      const old = reference.get(encoded)
      if (!old || (quality === 'high' ? !encoded.isDataTexture : !encoded.isCanvasTexture)) throw Error('貼圖上傳路徑錯誤')
      const read = () => {
        const data = new Uint8Array(w * h * 4)
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data)
        return data
      }
      // 固定同一個島面，排除斜邊和透明柱身的多重取樣差異，只比兩個上傳途徑。
      const hidden = []
      island.root.traverse(node => {
        if (node.isMesh && node.visible && node.name !== 'deck') {
          node.visible = false
          hidden.push(node)
        }
      })
      renderer.render(scene, camera)
      const a = read()
      const textures = info.memory.textures
      material.map = old
      renderer.render(scene, camera)
      if (info.memory.textures !== textures + 1) throw Error('回退貼圖未另外送至 WebGL')
      const b = read()
      let error = 0, peak = 0
      for (let i = 0; i < a.length; i++) {
        const diff = Math.abs(a[i] - b[i])
        error += diff
        peak = Math.max(peak, diff)
      }
      model.rgbaError = { total: error, peak, samples: a.length }
      if (peak > 1) throw Error('地面兩條上傳路徑的像素不一致 ' + peak)
      for (const node of hidden) node.visible = true
      material.map = encoded
      old.dispose()
      if (info.memory.textures !== textures) throw Error('回退貼圖未釋放')
    }
    frame(0, false, updates)
    for (let i = 1; i < settings.stages.length; i++) {
      frame(i - 1, true, 1, true)
      frame(i, false, 1, true)
      time += 1
      frame(i, false, 1)
    }
    island.dispose()
    const delta = memory().map((n, i) => n - start[i])
    if (delta.some(n => n !== 0)) throw Error(id + ' 換圖殘留 ' + delta)
    return { id, round, createMs, model, frames, delta }
  }
  const runs = []
  try {
    one('harbor-1', 0)
    for (let i = 1; i <= 2; i++) {
      // 第二輪反向，避免每張圖都落在同一個順序。
      for (const id of i === 1 ? mapIds : [...mapIds].reverse()) runs.push(one(id, i))
    }
    return { quality, ...spec, start, runs }
  } finally {
    renderer.dispose()
    renderer.forceContextLoss()
  }
}

const results = []
for (const spec of orientations) {
  for (const quality of spec.portrait ? ['low', 'high'] : ['high', 'low']) results.push(measure(quality, spec))
}
const record = {
  version: 1, mode, three: REVISION, browser: navigator.userAgent.match(/(?:Chrome|Edge)\/[\d.]+/)?.[0],
  dpr: 1, updates, names, columns: ['updateMs', 'submitMs', 'readbackMs', 'calls', 'triangles', 'geometries', 'textures', 'programs'],
  memory: ['geometries', 'textures', 'programs'], results,
}
document.title = JSON.stringify([results.length, results.reduce((sum, g) => sum + g.runs.length, 0), names.length])
document.body.textContent = JSON.stringify(record)
