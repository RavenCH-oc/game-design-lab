import { DirectionalLight, HemisphereLight, OrthographicCamera, Scene, WebGLRenderer } from 'three'

export const battlePitch = Math.asin(.74)

// 展示與出圖共用固定攝影棚。角度以水平線為零，俯視角向上增加。
export function studio(canvas) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  const camera = new OrthographicCamera(-1,1,1,-1,.01,100)
  const scene = new Scene()
  scene.add(new HemisphereLight(0xfffdf2,0x94adc9,1.83))
  function light(color, power, x, y, z) {
    const source = new DirectionalLight(color,power)
    source.position.set(x,y,z)
    scene.add(source)
  }
  light(0xffebcd,2.06,-4,6,4)
  light(0xd8efff,.83,4,1,3)
  light(0xfff7e8,2.37,2,4,-3)
  function resize(w,h) {
    renderer.setSize(w,h,false)
  }
  function aim(height, pitch, y = .74, x = 0, z = 0) {
    camera.left = -(camera.right = .5*height*canvas.width/canvas.height)
    camera.bottom = -(camera.top = .5*height)
    camera.position.set(x,y+Math.sin(pitch)*8,z+Math.cos(pitch)*8)
    camera.lookAt(x,y,z)
    camera.updateProjectionMatrix()
  }
  return { renderer, scene, camera, resize, aim, draw: () => renderer.render(scene,camera) }
}
