import type { Snapshot } from '../core/types.ts'
import type { Camera } from './projection.ts'

const interval = 1000/30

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
