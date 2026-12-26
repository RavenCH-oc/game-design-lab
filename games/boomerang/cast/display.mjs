import { CanvasTexture, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry } from 'three'
import { frameCamera, actorScale } from '../ui/ortho.mjs'
import { battleFit } from '../ui/projection.ts'
import { createActor } from './actors.mjs'
import { studio } from './studio.mjs'
import { sculpt } from './forms.mjs'
import { sample } from './motions.mjs'

// 360 × 740、無額外瀏海、標準直式操作盤的雙人實戰畫框，使用實際投影和人物比例。
const phone = battleFit({x:7,y:95,width:346,height:468.2}, true, true)
const ink = '#112e50'

function turntable(group, color, small) {
  const material = new MeshStandardMaterial({vertexColors:true, roughness:.74})
  sculpt(group, material, ({cuff,frame,loft}) => {
    function ring(tint,inner,outer,y) {
      loft(tint,[[y,outer,outer],[y,inner,inner]],48)
    }
    if (small) {
      ring(ink,.446,.61,.022)
      ring(color,.48,.575,.027)
      return
    }
    cuff(ink,0,-.15,0,.784,.074,.784,1,48)
    cuff('#ffad2f',0,-.114,0,.811,.042,.811,1,48)
    cuff(ink,0,-.068,0,.854,.049,.854,1,48)
    cuff('#ffeebf',0,-.038,0,.838,.037,.838,1,48)
    ring(ink,.743,.84,0)
    ring(color,.758,.817,.001)
    ring('#bd753c',.609,.63,.001)
    for (let i=0;i<16;i++) {
      frame(0,0,0,[0,i*Math.PI/8,0], () => {
        if (i%4) cuff('#ee9e43',0,0,.673,.011,.003,.023,.47,8)
        else cuff(ink,0,0,.671,.038,.003,.041,1,4)
        cuff(i%4 ? '#cbd6da' : color,0,-.064,.842,.041,.022,.022,.66,8)
      })
    }
  })
  const mask = document.createElement('canvas')
  mask.width = mask.height = 128
  const g = mask.getContext('2d')
  const gradient = g.createRadialGradient(64,64,2,64,64,64)
  gradient.addColorStop(0,'#ffffffec')
  gradient.addColorStop(.44,'#ffffffac')
  gradient.addColorStop(1,'#ffffff00')
  g.fillStyle = gradient
  g.fillRect(0,0,128,128)
  const shadow = new Mesh(new PlaneGeometry(1.23,.86),new MeshBasicMaterial({
    color:ink, map:new CanvasTexture(mask), transparent:true, opacity:.58, depthWrite:false,
  }))
  shadow.rotation.x = -Math.PI/2
  shadow.position.set(.054,.003,-.015)
  group.add(shadow)
  return shadow
}

export function display(canvas) {
  const {scene,renderer,camera,resize,aim,draw} = studio(canvas)
  let width = 0, height = 0, identity
  const figures = []
  function clear() {
    for (const {actor,group} of figures) {
      actor.dispose()
      group.removeFromParent()
      group.traverse(node => {
        node.geometry?.dispose()
        node.material?.map?.dispose()
        node.material?.dispose()
      })
    }
    figures.length = 0
  }
  function paint({id,color,turn,pitch,zoom,mini,action,tick}) {
    const key = [id,color,mini].join('/')
    if (key !== identity) {
      clear()
      for (let i=0;i<(mini ? 3 : 1);i++) {
        const actor = createActor(id,color), group = new Group()
        const shadow = turntable(group,color,mini)
        group.add(actor.root)
        scene.add(group)
        figures.push({actor,group,shadow})
      }
      identity = key
    }
    const ratio = Math.min(2,window.devicePixelRatio || 1)
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    if (w*ratio !== width || h*ratio !== height) {
      width = w*ratio
      height = h*ratio
      resize(Math.round(width),Math.round(height))
    }
    if (mini) {
      frameCamera(camera,{...phone,origin:{x:w/2,y:h/2+10}},{w,h})
    } else {
      const lift = action === 'win' ? .17 : 0
      const volume = Math.max(1.98+Math.sin(pitch)*.32+lift,1.94*h/w)
      aim(volume/zoom,pitch,.65-.32*Math.sin(pitch)+lift*.5+.38*Math.max(0,zoom-1))
    }
    const phase = sample(action,tick)
    for (const [i,{actor,group,shadow}] of figures.entries()) {
      if (mini) {
        actor.root.scale.setScalar(actorScale(phone))
        actor.root.rotation.y = (i-1)*Math.PI/2
        group.position.z = (i-1)*Math.min(96,w*.29)/(phone.zoom*phone.tilt)
      } else actor.root.rotation.y = turn
      actor.pose(...phase)
      shadow.material.opacity = action === 'fall' ? .57*(1-phase[1]) : .57
    }
    draw()
  }
  return {
    paint,
    dispose() {
      clear()
      renderer.dispose()
      if (!renderer.getContext().isContextLost()) renderer.forceContextLoss()
    },
  }
}
