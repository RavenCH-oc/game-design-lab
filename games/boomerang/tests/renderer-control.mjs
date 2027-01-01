import { OrthographicCamera, Scene, WebGLRenderer } from 'three'

// 只供 browser-profile.mjs 在獨立的 Chrome 測試頁以記憶體打包執行。
for (const antialias of [true,false]) {
  const canvas=document.createElement('canvas')
  canvas.id='depth'
  const renderer=new WebGLRenderer({ canvas, alpha:true, antialias, powerPreference:'low-power' })
  renderer.render(new Scene(),new OrthographicCamera(-1,1,1,-1,.1,100))
  renderer.dispose()
  renderer.forceContextLoss()
}
