import { AnimationMixer, LoopOnce } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createActor } from '../cast/actors.mjs'
import { studio, battlePitch } from '../cast/studio.mjs'
import { motions, sample } from '../cast/motions.mjs'
import { gameInfo } from '../core/config.ts'
import { actorIds, actors } from '../roster.ts'

const canvas = document.createElement('canvas')
document.body.append(canvas)
const { scene, draw, resize, aim } = studio(canvas)
const params = new URLSearchParams(location.search)
const id = params.get('id') ?? 'pip'
const mode = params.get('mode')
const ink = '#153451', team = '#39ffe0'

function picture(w,h,id,turn,pitch,size,y=.74,action='idle',p=0,t=.4,color=team) {
  const actor = createActor(id,color)
  actor.pose(action,p,t,!['kick','recall'].includes(action))
  actor.root.rotation.y = turn
  scene.add(actor.root)
  resize(w,h)
  aim(size,pitch,y)
  draw()
  actor.dispose()
}

function sheet(height,title,caption) {
  const board = document.createElement('canvas')
  board.width = 1536
  board.height = height
  const g = board.getContext('2d')
  const sky = g.createLinearGradient(0,0,0,board.height)
  sky.addColorStop(0,'#70d8e7')
  sky.addColorStop(.63,'#e2fcf4')
  sky.addColorStop(1,'#fff2ba')
  g.fillStyle = sky
  g.fillRect(0,0,board.width,board.height)
  function text(str,x,y,size,fill=ink,align='center') {
    g.fillStyle = fill
    g.textAlign = align
    g.textBaseline = 'middle'
    g.font = '900 '+size+'px "Microsoft JhengHei",system-ui,sans-serif'
    g.fillText(str,x,y)
  }
  function oval(x,y,w,h,color) {
    g.fillStyle = color
    g.beginPath()
    g.ellipse(x,y,w,h,0,0,2*Math.PI)
    g.fill()
  }
  g.fillStyle = ink
  g.fillRect(0,0,board.width,106)
  g.fillStyle = '#ffd451'
  g.fillRect(0,102,board.width,6)
  text('迴旋鏢亂鬥',55,54,46,'#ffda5b','left')
  text(title,360,55,36,'#f2fffe','left')
  text(caption,1478,54,27,'#80f7e6','right')
  return {board,g,text,oval}
}

async function motionSheet() {
  // 只把重載的 GLB 畫進圖表。另以相同鏡頭繪製程序模型，確認每格實際像素也吻合。
  canvas.hidden = true
  const {board,g,text,oval} = sheet(960,'動作圖鑑','GLB 重載 · 每秒 '+gameInfo.hz+' 刻')
  const tile = document.createElement('canvas')
  const w = tile.width = 224, h = tile.height = 240, span = 1.93
  const pixels = tile.getContext('2d',{willReadFrequently:true})
  function snapshot() {
    pixels.clearRect(0,0,w,h)
    pixels.drawImage(canvas,0,0)
    return pixels.getImageData(0,0,w,h).data
  }
  const frames = [
    ['run',5,1.22,.18,.77],['throw',4,-.54,.22,.73],['parry',5,-.14,.09,.72],
    ['slash',3,-.31,.72,.58],['kick',3,-.86,.2,.72],['win',19,-.32,.14,.87],
  ]
  const loader = new GLTFLoader()
  resize(w,h)
  for (const [i,who] of actorIds.entries()) {
    const {scene:loaded,animations} = await loader.loadAsync('/'+who+'.glb')
    const mixer = new AnimationMixer(loaded)
    const actor = createActor(who,team)
    const y = 178+i*254
    g.fillStyle = '#ffffff52'
    g.fillRect(0,y,board.width,h)
    text(actors[who].name,64,y+h/2,32)
    for (const [j,[key,tick,turn,pitch,center]] of frames.entries()) {
      const x = 241+j*230
      if (i===0) text(motions[key].name+' · 第 '+tick+' 刻',x,145,23)
      const clip = animations.find(a=>a.name===key)
      const action = mixer.clipAction(clip).setLoop(LoopOnce,1)
      action.clampWhenFinished = true
      action.play()
      mixer.setTime(Math.fround(tick/gameInfo.hz))
      loaded.rotation.y = turn
      scene.add(loaded)
      aim(span,pitch,center)
      draw()
      const captured = snapshot()
      oval(x,y+h*(.5+Math.cos(pitch)*center/span),62,10,'#20747b35')
      g.drawImage(canvas,x-w/2,y)
      action.stop()
      loaded.removeFromParent()
      actor.root.rotation.y = turn
      actor.pose(...sample(key,tick))
      scene.add(actor.root)
      draw()
      const source = snapshot()
      actor.root.removeFromParent()
      let delta = 0, coverage = 0
      for (let k=0;k<source.length;k++) {
        delta += Math.abs(captured[k]-source[k])
        if (k%4===3 && captured[k]>128) coverage++
      }
      if (coverage<w*h*.08) throw Error(who+' '+key+' 重載模型未入鏡')
      if (delta>source.length) throw Error(who+' '+key+' 重載前後畫面差距過大')
    }
    actor.dispose()
  }
  canvas.replaceWith(board)
}

if (mode === 'head' || mode === 'icon') {
  const size = mode === 'icon' ? 192 : 384
  picture(size,size,id,-.34,.17,1.16,id === 'bolt' ? 1.01 : id === 'ember' ? .932 : .982)
  if (mode === 'icon') {
    const output = document.createElement('output')
    output.textContent = canvas.toDataURL('image/webp',.96)
    canvas.replaceWith(output)
  }
} else if (mode === 'motion') {
  await motionSheet()
} else if (mode === 'lineup') {
  const {board,g,text,oval} = sheet(1008,'角色圖鑑','海風浮島競技節')
  for (const [x,y,r] of [[130,340,130],[520,240,65],[1035,370,120],[1515,202,80]]) {
    for (const [dx,dy,s] of [[-.75,0,.65],[0,-.3,1],[.81,.06,.55]]) {
      oval(x+r*dx,y+r*dy,r*s,r*.69*s,'#ebfcfd')
    }
  }
  for (const [i,who] of actorIds.entries()) {
    const {name,title:job} = actors[who]
    const x = 280+488*i
    oval(x,602,192,43,'#2c7b9b')
    oval(x,594,192,43,ink)
    oval(x,589,183,40,'#48c9c3')
    oval(x,588,176,37,'#fff9ce')
    oval(x,582,116,25,'#b5c9a6')
    picture(486,500,who,-.31,.16,1.725,.738)
    g.drawImage(canvas,x-243,127)
    text(name,x,687,52)
    text(job,x,743,26,'#285376')
    for (const [j,[turn,pitch,label]] of [[-Math.PI/2,.07,'側面'],[Math.PI,.07,'背面'],[.54,battlePitch,'實戰']].entries()) {
      const u = x-136+j*136
      picture(138,149,who,turn,pitch,1.77,.74)
      g.drawImage(canvas,u-69,778)
      text(label,u,958,20,'#29455e')
    }
  }
  canvas.replaceWith(board)
} else {
  const board = document.createElement('canvas')
  board.width = mode === 'poses' ? 1200 : 1260
  board.height = mode === 'poses' ? 900 : 840
  const g = board.getContext('2d')
  g.fillStyle = '#b8e4ed'
  g.fillRect(0,0,board.width,board.height)
  g.fillStyle = ink
  g.font = 'bold 16px sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  if (mode === 'poses') {
    const actions = ['idle','run','stop','throw','catch','parry','slash','kick','dash','recall','fall','win']
    const w = board.width/4, h = board.height/3
    actions.forEach((a,i) => {
      const x = (i%4)*w, y = Math.floor(i/4)*h
      picture(w,h-28,id,-.44,.27,1.81,.74,a,a === 'stop' ? .15 : .45,.1)
      g.drawImage(canvas,x,y)
      g.fillText(a,x+w/2,y+h-15)
    })
  } else {
    const w = board.width/3, h = board.height/2
    const views = [[0,.03],[-.62,.19],[-Math.PI/2,.03],[Math.PI,.1],[-.45,battlePitch],[Math.PI,battlePitch]]
    views.forEach(([turn,pitch],i) => {
      picture(w,h,id,turn,pitch,1.74,.75)
      g.drawImage(canvas,(i%3)*w,Math.floor(i/3)*h)
    })
  }
  canvas.replaceWith(board)
}
