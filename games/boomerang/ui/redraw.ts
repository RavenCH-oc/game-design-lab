import type { Snapshot } from '../core/types.ts'
import type { Camera } from './projection.ts'

const interval = 1000/30

// 同樣大小的視窗移到另一台螢幕，不一定會發出 resize 或媒體查詢事件。
// 只在可見時低頻檢查倍率，尺寸變化仍由原有 resize 即時處理。
export function watchResolution(paint: () => void) {
  let ratio = window.devicePixelRatio, timer: number | undefined
  function check() {
    if (ratio === window.devicePixelRatio) return
    ratio = window.devicePixelRatio
    paint()
  }
  function sync() {
    window.clearInterval(timer)
    if (!document.hidden) {
      check()
      timer = window.setInterval(check,250)
    }
  }
  window.addEventListener('resize',check)
  document.addEventListener('visibilitychange',sync)
  sync()
}

// 只對局前選角及逐刻回看省去重複繪製。實戰每幀照常走原本路徑。
// 視窗調整會重建相機，WebGL 啟用、換畫質或回退會改變 generation。
export function redraw() {
  let lastView: Snapshot | undefined, lastCamera: Camera | undefined
  let lastMode: 'preview' | 'review' | undefined
  let lastGeneration = 0, next = 0
  return (mode: 'preview' | 'review' | 'live', view: Snapshot, camera: Camera, generation: number, time: number) => {
    if (mode === 'live') {
      lastView = lastCamera = lastMode = undefined
      return true
    }
    const same = lastMode === mode && lastView === view && lastCamera === camera && lastGeneration === generation
    if (same && (mode === 'review' || time+0.25 < next)) return false
    next = (same && time-next < interval ? next : time) + interval
    lastMode = mode
    lastView = view
    lastCamera = camera
    lastGeneration = generation
    return true
  }
}
