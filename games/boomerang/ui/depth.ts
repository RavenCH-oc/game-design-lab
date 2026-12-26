import type { Snapshot, Event } from '../core/types.ts'
import type { Detail, SceneFrame, Stage } from './world3d.mjs'

export function depth(container: HTMLElement, choose: HTMLSelectElement, info: HTMLElement) {
  let stage: Stage | undefined, surface: HTMLCanvasElement | undefined
  let revision = 0
  function dispose() {
    revision++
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
    info.textContent = 'WebGL 無法使用，已切至 2D。可重選 3D 再試。'
  }
  async function select() {
    dispose()
    info.textContent = ''
    const detail = choose.value
    if (detail !== 'high' && detail !== 'low') return
    const ticket = revision
    try {
      const { createStage } = await import('./world3d.mjs')
      if (ticket !== revision) return
      const layer = surface = document.createElement('canvas')
      layer.id = 'depth'
      layer.setAttribute('aria-hidden', 'true')
      layer.addEventListener('webglcontextlost', e => {
        if (ticket === revision) { e.preventDefault(); failed('繪圖裝置中斷') }
      })
      container.append(layer)
      stage = createStage(layer, detail satisfies Detail)
      container.classList.add('lit')
    } catch (error) { if (ticket === revision) failed(error) }
  }
  choose.onchange = () => { choose.blur(); void select() }
  window.addEventListener('pagehide', dispose)
  window.addEventListener('pageshow', ev => { if (ev.persisted) void select() })
  void select()
  return {
    reset() { stage?.reset() },
    react(s: Snapshot, events: Event[], now = performance.now()) { stage?.react(s, events, now) },
    draw(frame: SceneFrame) {
      if (!stage) return false
      try { stage.draw(frame); return true }
      catch (error) { failed(error); return false }
    },
  }
}
