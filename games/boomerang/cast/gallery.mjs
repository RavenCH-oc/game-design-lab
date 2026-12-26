import { actors, actorIds, isActor, colors, levels } from '../roster.ts'
import { gameInfo } from '../core/config.ts'
import { isMapId } from '../core/maps.ts'
import { display } from './display.mjs'
import { motions, ticksOf } from './motions.mjs'
import { battlePitch } from './studio.mjs'

const el = id => document.getElementById(id)
const choices = [...document.querySelectorAll('[data-actor]')]
// 只有 WebGL 失效、改顯示大頭像時才需下載該角色的 384 px 版本。
const portraits = {
  pip: new URL('./pip.png',import.meta.url).href,
  bolt: new URL('./bolt.png',import.meta.url).href,
  ember: new URL('./ember.png',import.meta.url).href,
}
const teams = [...document.querySelectorAll('[data-team]')]
const cameras = [...document.querySelectorAll('[data-camera]')]
const poses = []
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const query = new URLSearchParams(location.search)
const state = {
  id:'pip', color:colors.A, action:'idle', tick:0,
  turn:-.32, pitch:.18, zoom:1, mini:false,
}
const angles = {
  home:[-.32,.18], front:[0,.055], side:[-Math.PI/2,.055], back:[Math.PI,.055],
  battle:[.53,battlePitch], phone:[0,battlePitch],
}
let canvas = el('model'), stage
let playing = !reduced.matches, last, frameId, elapsed = 0
const points = new Map()
const clamp = (x,a,b) => Math.max(a,Math.min(x,b))

function request() {
  if (!frameId && stage && !document.hidden) frameId = requestAnimationFrame(paint)
}
function paint(now) {
  frameId = undefined
  if (!stage || document.hidden) return
  const count = ticksOf(state.action), motion = motions[state.action]
  if (playing && last !== undefined) {
    const wait = motion.loop ? 0 : state.action === 'fall' ? 4 : 10
    elapsed = (elapsed + Math.min(100,now-last)*gameInfo.hz*Number(el('speed').value)/1000) % (count+wait)
    state.tick = Math.min(count,elapsed)
  }
  last = now
  const tick = Math.floor(state.tick)
  if (Number(el('progress').value) !== tick) el('progress').value = tick
  const frame = tick+' / '+count+' 刻'
  if (el('frame').textContent !== frame) el('frame').textContent = frame
  try { stage.paint(state) }
  catch (error) { fallback(error) }
  if (playing) request()
}
function play(on) {
  last = undefined
  playing = on
  el('play').textContent = on ? '暫停' : '播放'
  request()
}
function seek(tick) {
  state.tick = elapsed = tick
  play(false)
}
function action(key) {
  state.action = el('action').value = key
  elapsed = state.tick = 0
  el('progress').max = ticksOf(key)
  const motion = motions[key]
  el('progress').title = motion.follow ? '前搖 '+motion.ticks+' 刻，離手後收勢 '+motion.follow+' 刻' : motion.name
  for (const button of poses) button.setAttribute('aria-pressed',button.dataset.motion === key)
  play(!reduced.matches)
}
function gameUrl(id, fallback = false) {
  const next = new URLSearchParams({actor:id})
  if (isMapId(query.get('map'))) next.set('map',query.get('map'))
  if (query.get('game') === 'royale') next.set('game','royale')
  if (Object.hasOwn(levels,query.get('level'))) next.set('level',query.get('level'))
  if (fallback || query.get('view') === '2d') next.set('view','2d')
  return './?'+next
}
function pick(id) {
  state.id = id
  const {name,title} = actors[id]
  el('name').textContent = name
  el('role').textContent = title
  el('number').textContent = '0'+(actorIds.indexOf(id)+1)
  el('join').href = gameUrl(id,!stage)
  el('join').textContent = '用'+name+'上場'
  for (const button of choices) {
    const selected = button.dataset.actor === id
    button.setAttribute('aria-pressed',selected)
    if (selected && !stage) el('portrait').querySelector('img').src = portraits[id]
  }
  request()
}
function camera(key) {
  if (angles[key]) {
    state.turn = angles[key][0]
    state.pitch = angles[key][1]
    state.zoom = 1
  }
  state.mini = key === 'phone'
  el('phoneFrame').hidden = !state.mini
  el('tools').hidden = state.mini
  el('hint').textContent = state.mini ? '依戰場實際比例顯示 · 選其他鏡頭回到近景' : '拖曳旋轉 · 滾輪或雙指縮放'
  canvas.style.cursor = state.mini ? 'default' : ''
  for (const b of cameras) b.setAttribute('aria-pressed',b.dataset.camera === key)
  request()
}
function team(key) {
  state.color = colors[key]
  for (const b of teams) {
    b.style.setProperty('--tone',colors[b.dataset.team])
    b.setAttribute('aria-pressed',b.dataset.team === key)
  }
  request()
}
function zoom(factor) {
  state.zoom = clamp(state.zoom*factor,.65,1.96)
  request()
}

for (const button of choices) button.onclick = () => pick(button.dataset.actor)
for (const button of cameras) button.onclick = () => camera(button.dataset.camera)
for (const button of teams) button.onclick = () => team(button.dataset.team)
for (const [key,motion] of Object.entries(motions)) {
  const button = document.createElement('button')
  button.textContent = motion.name
  button.dataset.motion = key
  button.onclick = () => action(key)
  el('actions').append(button)
  el('action').add(new Option(motion.name,key))
  poses.push(button)
}
el('closer').onclick = () => zoom(1.16)
el('farther').onclick = () => zoom(1/1.16)
el('home').onclick = () => camera('home')
el('play').onclick = () => play(!playing)
el('step').onclick = () => seek((Math.floor(state.tick)+1)%(ticksOf(state.action)+1))
el('action').onchange = e => action(e.target.value)
el('progress').oninput = e => seek(Number(e.target.value))
el('retry').onclick = boot

function drag(dx,dy) {
  state.turn += dx
  state.pitch = clamp(state.pitch+dy,.03,1.36)
  camera()
}
function spread() {
  const [a,b] = points.values()
  return Math.max(8, Math.hypot(b.x-a.x,b.y-a.y))
}
function bind() {
  canvas.onkeydown = e => {
    if (e.key === ' ') play(!playing)
    else if (state.mini) return
    else if (e.key === 'ArrowLeft') drag(-.17,0)
    else if (e.key === 'ArrowRight') drag(.17,0)
    else if (e.key === 'ArrowUp') drag(0,.09)
    else if (e.key === 'ArrowDown') drag(0,-.09)
    else if (e.key === '+' || e.key === '=') zoom(1.16)
    else if (e.key === '-') zoom(1/1.16)
    else return
    e.preventDefault()
  }
  canvas.onwheel = e => {
    if (state.mini || e.ctrlKey) return
    e.preventDefault()
    zoom(Math.exp(clamp(-e.deltaY*.002,-.22,.22)))
  }
  canvas.onpointerdown = e => {
    if (state.mini || points.size >= 2 || e.button !== 0) return
    canvas.setPointerCapture(e.pointerId)
    points.set(e.pointerId,{x:e.clientX,y:e.clientY})
  }
  canvas.onpointermove = e => {
    const old = points.get(e.pointerId)
    if (!old || state.mini) return
    const size = points.size === 2 ? spread() : 0
    points.set(e.pointerId,{x:e.clientX,y:e.clientY})
    if (size) zoom(spread()/size)
    else drag((e.clientX-old.x)*.012,(e.clientY-old.y)*.008)
  }
  canvas.onlostpointercapture = canvas.onpointerup = canvas.onpointercancel = e => points.delete(e.pointerId)
  canvas.addEventListener('webglcontextlost',e => {
    e.preventDefault()
    if (e.target === canvas && stage) fallback('繪圖裝置中斷')
  })
}
function dispose() {
  points.clear()
  if (frameId) cancelAnimationFrame(frameId)
  frameId = last = undefined
  const old = stage
  stage = undefined
  old?.dispose()
}
function fallback(error) {
  console.warn('圖鑑已切換為角色頭像',error)
  dispose()
  document.body.classList.add('fallback')
  el('portrait').hidden = false
  pick(state.id)
}
function boot() {
  dispose()
  try {
    const next = canvas.cloneNode(false)
    canvas.replaceWith(next)
    canvas = next
    if (!canvas.getContext('webgl2',{alpha:true,antialias:true})) throw Error('未提供 WebGL 2')
    stage = display(canvas)
    bind()
    document.body.classList.remove('fallback')
    el('portrait').hidden = true
    pick(state.id)
  } catch (error) { fallback(error) }
}
new ResizeObserver(request).observe(el('viewport'))
reduced.addEventListener('change',e => { if (e.matches) play(false) })
document.addEventListener('visibilitychange',() => { last = undefined; points.clear(); request() })
window.addEventListener('pagehide',dispose)
window.addEventListener('pageshow',e => { if (e.persisted) boot() })
const start = query.get('actor')
state.id = isActor(start) ? start : 'pip'
el('back').href = gameUrl(state.id)
camera('home')
team('A')
action('idle')
boot()
