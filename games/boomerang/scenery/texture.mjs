import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three'

export function deckSurface(high, options) {
  const canvas = globalThis.document?.createElement('canvas')
  if (!canvas) return null
  canvas.width = high ? 1536 : 768
  canvas.height = high ? 1024 : 512
  return canvas.getContext('2d', options)
}

// 只讀取遊戲自己繪製的單張地面。直接交出 RGBA，省去上傳時的畫布像素轉換。
function pixels(g) {
  const { width, height } = g.canvas
  try {
    const { data } = g.getImageData(0, 0, width, height)
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  } catch {
    // 部分瀏覽器不允許讀回像素，沿用原畫布上傳。
    return undefined
  }
}

export function deckTexture(g, high) {
  const { canvas } = g
  const rgba = high && pixels(g)
  const texture = rgba ? new DataTexture(rgba, canvas.width, canvas.height) : new CanvasTexture(canvas)
  if (rgba) {
    texture.magFilter = LinearFilter
    texture.minFilter = LinearMipmapLinearFilter
    texture.generateMipmaps = true
    texture.flipY = true
    texture.needsUpdate = true
  }
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = high ? 4 : 1
  return texture
}
