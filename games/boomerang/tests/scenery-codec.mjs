import { CanvasTexture, LinearFilter, SRGBColorSpace } from 'three'
import { deckSurface as prepare, deckTexture as upload } from '../scenery/texture.mjs'

// 只在獨立成本測試中替換貼圖上傳方式，遊戲流程不讀實驗旗標。
export const reference = new WeakMap()
const mode = new URLSearchParams(location.search).get('mode')
export function deckSurface(high) {
  return prepare(high, mode === 'profile-cpu' ? { alpha: false, willReadFrequently: true } : undefined)
}
export function deckTexture(g, high) {
  if (mode === 'profile' || mode === 'profile-cpu') return upload(g, high)
  if (mode === 'profile-check') {
    const actual = upload(g, high)
    // 限於此臨時畫布，模擬阻擋像素讀回。接著實際渲染並比較回退貼圖。
    g.getImageData = () => { throw new Error('測試阻擋像素讀回') }
    try {
      const fallback = upload(g, high)
      if (!fallback.isCanvasTexture) throw Error('像素讀回失敗時沒有沿用畫布')
      reference.set(actual, fallback)
    } finally {
      delete g.getImageData
    }
    return actual
  }
  const old = new CanvasTexture(g.canvas)
  old.colorSpace = SRGBColorSpace
  old.anisotropy = high ? 4 : 1
  if (mode === 'profile-flat') {
    old.minFilter = LinearFilter
    old.generateMipmaps = false
    old.anisotropy = 1
  }
  if (mode === 'profile-unpack') {
    old.flipY = false
    old.repeat.y = -1
    old.offset.y = 1
    old.premultiplyAlpha = true
  }
  return old
}
