import { OrthographicCamera } from 'three'

// 以現有 CSS 座標為唯一基準。直式只換觀察方向與畫幅，不縮放物理或改寫輸入。
export const sine = 0.74
export const pitch = axes => axes.portrait ? Math.min(1 / axes.tilt, 0.84) : Math.min(axes.tilt, 0.81)
export const actorScale = (camera, preview = false) => preview ? 1.19 : camera.zoom < 32 ? 1.14 : 1.06

export function frameCamera(camera, axes, { w, h }) {
  const { zoom, origin, portrait, tilt } = axes
  const sine = pitch(axes), cosine = Math.sqrt(1 - sine ** 2)
  const scaleX = zoom * (portrait ? tilt : 1)
  const scaleY = zoom * (portrait ? 1 : tilt) / sine
  camera.left = -origin.x / scaleX
  camera.right = (w - origin.x) / scaleX
  camera.top = origin.y / scaleY
  camera.bottom = (origin.y - h) / scaleY
  camera.position.set(portrait ? -cosine * 36 : 0, sine * 36, portrait ? 0 : cosine * 36)
  camera.lookAt(0, 0, 0)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
}

export function orthographic() {
  return new OrthographicCamera(-1, 1, 1, -1, 0.1, 100)
}

// 在鏡頭射線上抬高鏢身，畫面中心仍在同一個地表點，尾跡也沿用該點。
export function raiseOnRay(point, pos, height, axes) {
  const { portrait } = axes
  const sine = pitch(axes), cosine = Math.sqrt(1 - sine ** 2)
  const depth = height * cosine / sine
  point.set(pos.x - (portrait ? depth : 0), height, pos.y + (portrait ? 0 : depth))
}
