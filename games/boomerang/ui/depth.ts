import type { Snapshot, Event } from '../core/types.ts'
import type { Detail, SceneFrame, Stage } from './world3d.mjs'

export function depth(container: HTMLElement, choose: HTMLSelectElement, info: HTMLElement, sync: () => void) {
  let stage: Stage | undefined, surface: HTMLCanvasElement | undefined
  let pending: WebGL2RenderingContext | undefined
  let revision = 0
  function dispose() {
    revision++
    pending?.getExtension('WEBGL_lose_context')?.loseContext()
    pending = undefined
    stage?.dispose()
    stage = undefined
    surface?.remove()
    surface = undefined
    container.classList.remove('lit')
  }
  function failed(error: unknown) {
    console.warn('3D 戰場暫時無法使用，已切至 2D。', error)
    dispose()
    choose.value = '2d'
    sync()
    info.textContent = 'WebGL 無法使用，已切至 2D。可重選 3D 再試。'
  }
  async function select() {
    dispose()
    info.textContent = ''
    const detail = choose.value
    if (detail !== 'high' && detail !== 'low') return
    const ticket = revision
    try {
      const layer = surface = document.createElement('canvas')
      layer.id = 'depth'
      layer.setAttribute('aria-hidden', 'true')
      layer.addEventListener('webglcontextlost', e => {
        if (ticket === revision) { e.preventDefault(); failed('繪圖裝置中斷') }
      })
      // 先在實際要用的畫布建立繪圖環境。無 WebGL 就省下整批 3D 模組下載。
      const gl = layer.getContext('webgl2', { alpha:true, antialias:detail === 'high', powerPreference:'low-power' })
      if (!gl) throw Error('未提供 WebGL 2')
      pending = gl
      const { createStage } = await import('./world3d.mjs')
      if (ticket !== revision) return
      if (gl.isContextLost()) throw Error('繪圖裝置中斷')
      stage = createStage(layer, detail satisfies Detail)
      pending = undefined
      container.append(layer)
      container.classList.add('lit')
    } catch (error) { if (ticket === revision) failed(error) }
  }
  choose.onchange = () => { choose.blur(); void select() }
  window.addEventListener('pagehide', dispose)
  window.addEventListener('pageshow', ev => { if (ev.persisted) void select() })
  void select()
  return {
    get generation() { return stage ? revision : 0 },
    reset() { stage?.reset() },
    react(s: Snapshot, events: Event[], now = performance.now()) { stage?.react(s, events, now) },
    draw(frame: SceneFrame) {
      if (!stage) return false
      try { stage.draw(frame); return true }
      catch (error) { failed(error); return false }
    },
  }
}
