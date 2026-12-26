import { DirectionalLight, Group, HemisphereLight, Matrix4, Mesh, PerspectiveCamera, Quaternion,
  Scene, Vector3, WebGLRenderer } from 'three'
import { createActor, createBlade } from '../cast/actors.mjs'
import { sculpt } from '../cast/forms.mjs'
import { getMap } from '../core/maps.ts'
import { settings } from '../core/config.ts'
import { colors } from '../roster.ts'
import { createIsland } from '../scenery/island.mjs'

const W = 1440, H = 1080, tau = 2*Math.PI
const draft = document.body.dataset.draft === '1'
const {cos,sin,PI} = Math
function canvas(w,h) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}
const art = canvas(W,H)
const g = art.getContext('2d',{alpha:false})
const mask = canvas(W,H)
const stencil = mask.getContext('2d')
const mini = canvas(288,216).getContext('2d',{willReadFrequently:true})
mini.imageSmoothingQuality = 'high'
const silhouettes = []

// 每個角色和飛鏢單獨投影到縮圖大小。只計模型，描邊、光效和文字不算在內。
function project(id,source) {
  mini.clearRect(0,0,288,216)
  mini.drawImage(source,0,0,288,216)
  silhouettes.push({id,data:mini.getImageData(0,0,288,216).data})
}
function measure() {
  const rows = silhouettes.map(({id,data},i)=>{
    const nearer = silhouettes.slice(i+1)
    let left=288, right=-1, top=216, bottom=-1, pixels=0, overlap=0, title=0
    for (let y=0;y<216;y++) for (let x=0;x<288;x++) {
      const k = (y*288+x)*4+3
      if (data[k]<128) continue
      left = Math.min(left,x)
      right = Math.max(right,x)
      top = Math.min(top,y)
      bottom = Math.max(bottom,y)
      pixels++
      if (nearer.some(n=>n.data[k]>=128)) overlap++
      if (x>=40 && x<248 && y>=4 && y<40) title++
    }
    return {id,left,top,right,bottom,pixels,overlap,title}
  })
  const output = document.createElement('output')
  output.id = 'measure'
  output.textContent = JSON.stringify(rows)
  document.body.append(output)
}
function gradient(y,h,stops) {
  const grad = g.createLinearGradient(0,y,0,y+h)
  stops.forEach(([t,c]) => grad.addColorStop(t,c))
  g.fillStyle = grad
  g.fillRect(0,y,W,h)
}
function polygon(points,fill) {
  g.beginPath()
  for (const [x,y] of points) g.lineTo(x,y)
  g.closePath()
  g.fillStyle = fill
  g.fill()
}
function star(x,y,r,color='#fffef5',turn=0) {
  const points = []
  for (let i=0;i<8;i++) {
    const a = turn+i*PI/4
    const s = r*(i%2 ? .27 : i%4 ? 1.2 : .83)
    points.push([x+cos(a)*s,y+sin(a)*s])
  }
  polygon(points,color)
}
function shade(x,y,w,h,color) {
  g.save()
  g.translate(x,y)
  g.scale(w,h)
  const grad = g.createRadialGradient(0,0,0,0,0,1)
  grad.addColorStop(0,color)
  grad.addColorStop(1,'#00000000')
  g.fillStyle = grad
  g.fillRect(-1,-1,2,2)
  g.restore()
}
function ribbon(p0,p1,p2,p3,radius,fill) {
  const points = []
  for (let i=0;i<=50;i++) {
    const t = i/50, s = 1-t
    const at = j => s**3*p0[j]+3*s*s*t*p1[j]+3*s*t*t*p2[j]+t**3*p3[j]
    const tangent = j => s*s*(p1[j]-p0[j])+2*s*t*(p2[j]-p1[j])+t*t*(p3[j]-p2[j])
    const x = at(0), y = at(1), a = Math.atan2(tangent(1),tangent(0))
    const half = radius*sin(PI*t)**.8
    points.push([x+half*sin(a),y-half*cos(a)])
    points.unshift([x-half*sin(a),y+half*cos(a)])
  }
  polygon(points,fill)
}

function bunting() {
  for (const side of [1,-1]) {
    g.save()
    if (side<0) {
      g.translate(W,24)
      g.scale(-1,1)
    }
    const y = x => 128-.4*x-.0015*x*x
    g.beginPath()
    for (let x=-10;x<242;x+=4) g.lineTo(x,y(x))
    g.lineWidth = 6
    g.strokeStyle = '#185b90'
    g.stroke()
    const tones = ['#ff7650','#ffdd4b','#ecffed','#4df0d6']
    for (let i=0;i<4;i++) {
      const x = 45*i-3, dx = 38, l = 73-i*6
      const color = tones[side===1 ? i : 3-i]
      const low = [x+dx*.78,y(x)+l]
      polygon([[x,y(x)],[x+dx,y(x+dx)],low],color)
      polygon([[x+dx*.71,y(x+dx*.71)],[x+dx,y(x+dx)],low],'#17568535')
    }
    g.restore()
  }
}

function gleam(x,y,r,turn=.18) {
  g.save()
  g.globalCompositeOperation = 'lighter'
  shade(x,y,r*2.1,r*2.1,'#ffdd5aad')
  star(x,y,r,'#fcfff1',turn)
  star(x,y,r*.49,'#ffe4a4',turn+PI/4)
  g.restore()
}

function sky() {
  gradient(0,H,[[0,'#126ec8'],[.22,'#169fec'],[.39,'#5dd6fa'],[.55,'#defff2'],[1,'#ffdfaf']])
  const rays = g.createRadialGradient(727,650,75,727,650,812)
  rays.addColorStop(0,'#fffbe555')
  rays.addColorStop(1,'#e3fbff00')
  for (let i=0;i<18;i++) {
    const a = -.18-i*.165, b = a-.03-.07*(.5+.5*sin(i*2.6))
    polygon([[727,650],[727+1050*cos(a),650+1050*sin(a)],[727+1050*cos(b),650+1050*sin(b)]],rays)
  }
  gradient(548,H-548,[[0,'#52dcd4'],[.31,'#039fda'],[1,'#3554b3']])
  for (let i=0;i<120;i++) {
    const x = 735+738*sin(i*103.1), y = 547+150*(.5+.5*sin(i*12.7))
    const r = 7+14*(1+cos(i*3.4))
    polygon([[x-r,y],[x,y-2],[x+r,y],[x+4,y+3]],'#cefffb6b')
  }
  bunting()
}

// 封面抓取出手的一瞬，拉開左臂與耳尖的輪廓。原本的遊戲動畫不需要改動。
function direct(id,pose) {
  const node = name => pose.getObjectByName(name)
  function reach(name,x,y,z) {
    const joint = node(name)
    joint.quaternion.setFromUnitVectors(new Vector3(0,-1,0),new Vector3(x,y,z).normalize())
      .premultiply(joint.parent.getWorldQuaternion(new Quaternion()).invert())
  }
  if (id === 'pip') {
    reach('Arm_L',.86,.15,.61)
    // 給近拍的左拳套補上放開的三指，掌面稍微朝向鏡頭。
    const palm = node('Forearm_L')
    const up = new Vector3(-.91,-.37,-.5).normalize()
    const side = new Vector3().crossVectors(up,new Vector3(0,0,1)).normalize()
    const front = new Vector3().crossVectors(side,up)
    palm.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(side,up,front))
      .premultiply(palm.parent.getWorldQuaternion(new Quaternion()).invert())
    sculpt(palm,palm.children.find(n=>n.isMesh).material,({oval,disc,frame})=>{
      for (const i of [-1,0,1]) {
        frame(.049*i,-.169,.012,[.18,0,i*.26],()=>{
          oval('#673638',0,-.036,0,.037,i ? .058 : .077,.042,.8)
          oval('#9b533b',0,-.054,.033,.024,.024,.012,.86)
        })
      }
      disc('#8d4836',.009,-.134,.091,.053,.041,.013)
    })
    node('Ear_L').rotation.z -= .10
  } else if (id === 'ember') {
    node('Head').rotation.y -= .21
    node('Head').rotation.x -= .12
    node('Tail').rotation.x = .07
    node('Tail').rotation.z = -.18
  }
}

// 先以三維攝影機各自取景，再按遠近疊放。角色情緒、透視、陰影皆來自同一個模型。
function render() {
  const renderer = new WebGLRenderer({alpha:true,antialias:true})
  const scale = draft ? 1 : 1.5
  renderer.setSize(W*scale,H*scale,false)
  if (!draft) g.imageSmoothingQuality = stencil.imageSmoothingQuality = 'high'
  const scene = new Scene()
  scene.add(new HemisphereLight(0xfffcf3,0x94bfea,1.92))
  function light(color,power,x,y,z) {
    const lamp = new DirectionalLight(color,power)
    lamp.position.set(x,y,z)
    scene.add(lamp)
    return lamp
  }
  const key = light(0xffefcb,2.46,-4,6,4)
  light(0xc4eaff,.82,4,2,3)
  light(0xfff1c0,2.7,2,4,-3)

  function shoot(root,x,y,px,distance,pitch,ink=0,opacity=1) {
    const camera = new PerspectiveCamera(360/PI*Math.atan(H/(2*px*distance)),W/H,.04,90)
    camera.position.set(0,distance*sin(pitch),distance*cos(pitch))
    camera.lookAt(0,0,0)
    camera.setViewOffset(W,H,W*.5-x,H*.5-y,W,H)
    scene.add(root)
    renderer.render(scene,camera)
    g.save()
    g.globalAlpha = opacity
    if (ink) {
      project(root.name,renderer.domElement)
      stencil.clearRect(0,0,W,H)
      stencil.drawImage(renderer.domElement,0,0,W,H)
      stencil.globalCompositeOperation = 'source-in'
      stencil.fillStyle = '#123251'
      stencil.fillRect(0,0,W,H)
      stencil.globalCompositeOperation = 'source-over'
      for (let i=0;i<12;i++) g.drawImage(mask,ink*cos(i*tau/12),ink*(sin(i*tau/12)+.52))
    }
    if (!draft && !ink) g.filter = 'blur(1px)'
    g.drawImage(renderer.domElement,0,0,W,H)
    g.restore()
    root.removeFromParent()
  }

  // 封面只留右側一座燈塔，連同碼頭上的底座與陰影一起挪到後方。
  const map = getMap('harbor-1')
  const harbor = createIsland(draft ? map : {...map,pillars:[{x:5.72,y:-4.98}]},'high')
  harbor.update(settings.stages[0],null,[],1.2,false)
  function prop(name,x,y,px,tilt=.08,opacity=1) {
    const source = harbor.root.getObjectByName(name)
    const mesh = new Mesh(source.geometry,source.material)
    shoot(mesh,x,y,px,10,tilt,0,opacity)
  }
  if (draft) {
    gradient(0,H,[[0,'#1b93e2'],[.29,'#4edbff'],[.56,'#defff0'],[1,'#fff7d7']])
    gradient(592,H-592,[[0,'#52dce6'],[.34,'#1db6d6'],[1,'#337fc8']])
    prop('clouds',62,356,152)
    prop('clouds',1312,334,161)
    prop('clouds',279,534,116,.07,.88)
    prop('clouds',1032,501,143,.12,.91)
    prop('sky',164,636,81)
    prop('sky',1314,609,64)
  } else {
    sky()
    prop('clouds',68,342,120,.13,.77)
    prop('clouds',1412,314,116,.16,.84)
    prop('clouds',362,480,78,.07,.74)
    prop('clouds',875,489,115,.12,.83)
    prop('sky',906,578,54)
    prop('sky',224,560,51)
  }
  harbor.root.getObjectByName('clouds').parent.visible = false
  if (draft) {
    harbor.root.rotation.y = -.08
    shoot(harbor.root,720,884,168,17,.248)
  } else {
    harbor.root.rotation.y = .14
    shoot(harbor.root,720,904,159,14,.284)
  }
  harbor.dispose()

  // 金色軌跡先經過角色背後，沿左下角轉到前景的迴旋鏢。
  function trail(start,end,offset,width,fill) {
    const point = (u,edge) => {
      const t = start+(end-start)*u
      const radius = offset+edge*width*(draft ? .10+.90*t : t**.67)
      const a = draft ? -.14-t*4.85 : -.05-t*5.03
      const x = (650+radius)*cos(a), y = ((draft ? 370 : 354)+radius)*sin(a)
      return [720+x*.995+y*.1,(draft ? 617 : 628)+y*.995-x*.1]
    }
    const points = []
    for (let i=0;i<=144;i++) points.push(point(i/144,1))
    for (let i=144;i>=0;i--) points.push(point(i/144,-1))
    polygon(points,fill)
  }
  function arc(a,b) {
    if (!draft) {
      g.save()
      g.shadowColor = '#ffe549'
      g.shadowBlur = 36
      trail(a,b,0,39,'#ffbc2166')
      g.restore()
      trail(a,b,0,46,'#fff5b367')
      trail(a,b,24,10,'#fff6aee6')
      trail(a,b,-53,3,'#fff3adb5')
    }
    trail(a,b,0,36,'#ff9836')
    trail(a,b,0,31,'#ffcc23')
    trail(a,b,4,19,'#ffe958')
    trail(a,b,10,7,'#fffbd3')
    trail(a,b,draft ? 48 : 66,2.8,'#fff4aa')
  }
  const corner = draft ? .692 : .717
  if (draft) arc(0,corner)
  shade(660,934,262,58,'#56296589')
  shade(244,draft ? 863 : 826,187,38,'#362c565e')
  shade(1122,draft ? 884 : 797,207,41,'#3a286899')
  if (!draft) {
    arc(0,corner)
    ribbon([-50,716],[80,710],[172,681],[304,610],18,'#a77bffe3')
    ribbon([-20,675],[145,676],[230,591],[338,561],7,'#ffead2')
    ribbon([-28,776],[190,750],[235,640],[340,588],4,'#ffffff')
    ribbon([-70,638],[109,620],[212,603],[345,568],9,'#ffbb4fd3')
    renderer.shadowMap.enabled = true
    key.castShadow = true
    key.shadow.mapSize.set(1024,1024)
    key.shadow.intensity = .43
    key.shadow.normalBias = .003
    key.shadow.bias = -.00025
    key.shadow.radius = 6
    Object.assign(key.shadow.camera,{left:-1.2,right:1.2,bottom:-1.2,top:1.2,near:1,far:14})
    key.shadow.camera.updateProjectionMatrix()
  }

  function player(id,seat,motion,x,y,px,distance,turn,roll) {
    const actor = createActor(id,colors[seat])
    actor.pose(...motion)
    const pose = new Group()
    pose.name = id
    actor.root.position.y = -.76
    pose.add(actor.root)
    pose.rotation.set(0,turn,roll,'ZXY')
    if (!draft) {
      direct(id,pose)
      pose.traverse(n=>{ if (n.isMesh) n.receiveShadow = true })
    }
    shoot(pose,x,y,px,distance,.085,draft ? 3 : 4)
    actor.dispose()
  }
  if (draft) {
    player('ember','D',['dash',.43,.15,false],266,635,312,4.4,1.05,.10)
    player('bolt','B',['parry',.48,.27,true],1110,618,322,4.2,-.52,-.11)
    player('pip','A',['throw',.09,.1,false,true],657,601,455,3.15,.51,-.12)
  } else {
    player('ember','D',['dash',.43,.15,false],257,576,305,4.3,.70,.12)
    ribbon([1,836],[203,883],[296,772],[402,703],14,'#69f5ffab')
    ribbon([42,855],[206,867],[272,798],[399,708],5,'#f6ffed')
    ribbon([33,787],[132,803],[286,773],[363,698],5,'#ffde949c')
    player('bolt','B',['parry',.48,.27,true],1134,537,327,4.1,-.47,-.17)
    ribbon([1016,504],[914,558],[916,730],[1083,748],18,'#68fbffd3')
    ribbon([1019,504],[926,560],[931,721],[1083,748],6,'#fffef4')
    ribbon([994,544],[934,609],[978,685],[1046,706],4,'#dbfffd')
    gleam(988,585,27)
    gleam(965,691,14)
    player('pip','A',['throw',.09,.1,false,true],650,596,425,2.9,.38,-.18)
    ribbon([859,647],[901,620],[1011,820],[1214,833],24,'#ffbe3377')
    ribbon([862,638],[946,643],[1006,847],[1223,814],6,'#fff0a5ed')
    g.save()
    g.globalCompositeOperation = 'screen'
    shade(1020,945,279,115,'#ffe36daa')
    g.restore()
  }
  arc(corner-.001,1)
  const blade = createBlade(colors.A)
  if (draft) {
    blade.rotation.set(1.3,.26,-.68,'ZXY')
    shoot(blade,911,858,844,1.8,0,1.4)
  } else {
    blade.rotation.set(1.14,.13,-.38,'ZXY')
    shoot(blade,1028,898,847,1.75,0,1.4)
  }
  if (draft) {
    for (const [x,y,r] of [[129,781,20],[337,938,28],[740,988,17],[1134,770,22],[1034,332,13],[398,301,20]]) {
      star(x,y,r,'#ffffd6',.18)
    }
  } else {
    for (const [x,y,r] of [[134,809,24],[334,951,32],[706,980,16],[1221,834,33],[1010,942,15],
      [1005,333,13],[398,301,23],[110,466,14],[1325,425,22],[866,638,19],[570,405,10]]) gleam(x,y,r)
  }
  blade.traverse(n => { n.geometry?.dispose(); n.material?.dispose() })
  key.shadow.dispose()
  renderer.dispose()
  renderer.forceContextLoss()
}

// 試排只用本機系統字體。正式交接的 4:3 底圖本身不帶文字。
function proof() {
  const name = [...'迴旋鏢亂鬥']
  const layer = canvas(1080,256)
  const label = layer.getContext('2d',{willReadFrequently:true})
  label.translate(540,119)
  label.transform(1.11,-.018,-.16,1,0,0)
  label.font = '1000 150px "Microsoft JhengHei UI","Microsoft JhengHei",system-ui,sans-serif'
  label.textAlign = 'center'
  label.textBaseline = 'middle'
  label.lineJoin = 'round'
  const x = i => (i-2)*153
  for (const [color,weight,dy] of [['#ddf8ff',34,10],['#ddf8ff',34,0],
    ['#12304b',25,10],['#12304b',25,0]]) {
    label.lineWidth = weight
    label.strokeStyle = color
    name.forEach((s,i)=>label.strokeText(s,x(i),dy))
  }
  name.forEach((s,i)=>{
    const color = label.createLinearGradient(0,-46,0,70)
    color.addColorStop(0,i<3 ? '#ffffff' : '#ffef7d')
    color.addColorStop(1,i<3 ? '#afedff' : '#ff9c12')
    label.strokeStyle = label.fillStyle = color
    label.lineWidth = 2.5
    label.strokeText(s,x(i),0)
    label.fillText(s,x(i),0)
  })
  const {data} = label.getImageData(0,0,layer.width,layer.height)
  let l = layer.width, r = 0, t = layer.height, b = 0
  for (let y=0;y<layer.height;y++) for (let x=0;x<layer.width;x++) {
    if (!data[4*(x+y*layer.width)+3]) continue
    l = Math.min(l,x); r = Math.max(r,x)
    t = Math.min(t,y); b = Math.max(b,y)
  }
  const w = r-l+1, h = b-t+1
  if (w<=0 || h<=0) throw Error('找不到可供試排的系統字體')
  const s = Math.min(1040/w,173/h)
  g.drawImage(layer,l,t,w,h,(W-s*w)/2,22,w*s,h*s)
}

function deliver(id,source) {
  const node = document.createElement('output')
  node.id = id
  node.textContent = source.toDataURL('image/webp',.95)
  document.body.append(node)
}
try {
  render()
  measure()
  deliver('hero',art)
  const small = canvas(288,216)
  const thumb = small.getContext('2d',{alpha:false})
  thumb.imageSmoothingQuality = 'high'
  thumb.drawImage(art,0,0,288,216)
  deliver('small',small)
  if (!draft) {
    proof()
    thumb.drawImage(art,0,0,288,216)
    deliver('title',small)
  }
} catch (error) {
  const reason = document.createElement('pre')
  reason.textContent = error.message
  document.body.append(reason)
}
