import { getTerrain, outline, terrainIds, type Terrain, type TerrainId } from '../index.ts'
import { colors, levels, type Level } from '../roster.ts'
import { abyss, tones } from '../scenery/terrain-shape.ts'
import { el } from './input.ts'
import type { Recap } from './recap.ts'

export type TerrainChoice = Readonly<{
  id: TerrainId, seats: 2 | 4, level: Level, seed: number, roll: boolean
}>

export function rematch(choice: TerrainChoice): TerrainChoice {
  return choice.roll ? { ...choice, seed: (choice.seed + 1) >>> 0 } : choice
}

const clips: Partial<Record<TerrainId,{ at:number, technique:string, control:string }>> = {
  'castle-1': { at:205, technique:'折返', control:'不折返' },
  'bridges-1': { at:128, technique:'踢落', control:'不踢' },
  'altar-1': { at:48, technique:'格擋', control:'不格擋' },
}
export type TerrainDemo = { id:TerrainId, label:string, clip:Recap, at:number, done:()=>void }

// 小圖按實際邊界、實牆和出生點縮放。直式與戰場同向，自己在下方。
function miniature(map: Terrain, seats: 2 | 4, portrait: boolean) {
  const make = (tag: string, attrs: Record<string,string | number>) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg',tag)
    for (const [key,value] of Object.entries(attrs)) node.setAttribute(key,String(value))
    return node
  }
  const stage = map.stages[0]!
  const w = (portrait ? stage.y : stage.x) + 0.35, h = (portrait ? stage.x : stage.y) + 0.35
  const svg = make('svg',{ viewBox: [-w,-h,w*2,h*2].join(' '), 'aria-hidden':'true' })
  const field = make('g',{ transform: portrait ? 'rotate(-90)' : 'rotate(0)' })
  const edge = outline(stage).map(p=>p.x+','+p.y).join(' ')
  const clip = make('clipPath',{ id: 'edge-'+map.id })
  clip.append(make('polygon',{ points:edge }))
  field.append(clip,make('polygon',{ points:edge, fill:tones.floor, stroke:tones.edge, 'stroke-width':0.18 }))
  const pits = make('g',{ 'clip-path':'url(#edge-'+map.id+')' })
  for (const { left,right,top,bottom } of map.holes) pits.append(make('rect',{
    x:left, y:top, width:right-left, height:bottom-top,
    fill:abyss[map.id], stroke:tones.edge, 'stroke-width':0.18,
  }))
  field.append(pits)
  for (const {a,b,r} of map.walls) {
    field.append(make('line',{ x1:a.x, y1:a.y, x2:b.x, y2:b.y, stroke:tones.wall,
      'stroke-width':r*2, 'stroke-linecap':'round' }))
  }
  const {x,y} = seats===2 ? map.duel : map.royale
  const point = (x:number,y:number,fill:string) =>
    make('circle',{ cx:x, cy:y, r:0.6, fill, stroke:'#102b47','stroke-width':0.19 })
  field.append(point(-x,-y,colors.A),point(x,y,colors.B))
  if (seats===4) field.append(point(-x,y,colors.C),point(x,-y,colors.D))
  svg.append(field)
  return svg
}

// 只有按下「開始對戰」才交給主畫面。取消不會重置戰果、回看或一般對戰選項。
export function terrainMenu(start: (choice:TerrainChoice)=>void, leave: ()=>void, play: (demo:TerrainDemo)=>void) {
  const menu = el<HTMLDialogElement>('terrainMenu')
  const select = (id:string)=>el<HTMLSelectElement>(id)
  const seats = select('terrainSeats'), level = select('terrainLevel'), seed = select('terrainSeed')
  const detail = select('detail'), quality = select('terrainDetail')
  for (const [id,name] of Object.entries(levels)) level.add(new Option(name,id))
  for (const option of detail.options) quality.add(new Option(option.text,option.value))
  let id: TerrainId = terrainIds[0], base = 42, home = true
  let preferred: 2 | 4 = 2
  const demo = el<HTMLButtonElement>('terrainDemo'), control = el<HTMLButtonElement>('terrainControl')
  const examples = el('terrainExamples'), error = el('terrainError')
  let request: AbortController | undefined
  function cancel() {
    request?.abort()
    request = undefined
    error.hidden = true
    demo.disabled = control.disabled = false
  }
  menu.addEventListener('close',cancel)
  const cards = terrainIds.map(key=>{
    const map = getTerrain(key)
    const button = document.createElement('button'), title = document.createElement('b')
    const players = document.createElement('small')
    title.textContent = map.name
    players.textContent = map.seats.length===1 ? map.seats[0]+' 人限定' : '2 或 4 人'
    players.toggleAttribute('data-limited',map.seats.length===1)
    title.append(players)
    button.dataset.terrain = key
    button.onclick = ()=>{ id=key; reflect() }
    button.append(title)
    el('terrainCards').append(button)
    return { map, button }
  })
  const count = ()=>seats.value==='4' ? 4 : 2
  const choice = ()=>rematch({id,seats:count(),level:level.value as Level,seed:base,roll:seed.value==='next'})
  let drawn = ''
  function pictures() {
    const portrait = document.body.classList.contains('portrait')
    const pose = String(preferred)+portrait
    if (drawn===pose) return
    drawn = pose
    for (const {button,map} of cards) {
      const team = map.seats.includes(preferred) ? preferred : map.seats[0]!
      button.querySelector('svg')?.remove()
      button.prepend(miniature(map,team,portrait))
    }
  }
  function reflect() {
    cancel()
    const map = getTerrain(id)
    for (const option of seats.options) option.disabled = !map.seats.includes(option.value==='4' ? 4 : 2)
    // 預覽限定四人的場地，切回其他地圖時仍保留玩家剛選的人數。
    seats.value = String(map.seats.includes(preferred) ? preferred : map.seats[0])
    const current = choice()
    for (const {button,map} of cards) button.setAttribute('aria-pressed',String(id===map.id))
    pictures()
    const duel = current.seats===2
    const pair = clips[id]
    examples.hidden = !home || !duel || !pair
    if (pair) {
      demo.textContent = '看'+pair.technique+'戰例'
      control.textContent = '對照・'+pair.control
    }
    el('terrainHint').textContent = map.hint
    el('terrainMove').textContent = '青點是你。' + (map.holes.length ? '衝刺 3 m 可越缺口。' : '牆會擋鏢，空手可踢。') +
      (duel ? '離手 0.2 秒後，再按投擲可折返。' : '混戰不能主動折返。')
    const tag = duel ? 'S2 · '+(quality.value==='2d'?'2D P0':'P2')+' · B 0.58 m' +
      (current.level==='master'?' · M0':'') : '混戰 · A 0.49 m'
    el('terrainRules').textContent = tag+' · C150 · #'+current.seed
  }
  seats.onchange=()=>{ preferred=count(); reflect() }
  for (const field of [level,seed,quality]) field.onchange = reflect
  // 先等主畫面更新橫直方向，再重畫局前小圖。
  window.addEventListener('resize',()=>{ if (menu.open) requestAnimationFrame(()=>{ if (menu.open) pictures() }) })
  el('terrainClose').onclick = ()=>menu.close()
  el('terrainExit').onclick = ()=>{ menu.close(); leave() }
  function applyQuality() {
    if (quality.value!==detail.value) {
      detail.value = quality.value
      detail.dispatchEvent(new Event('change'))
    }
  }
  // 戰例只從首頁開啟，離開後還原原先選擇。換圖或立即開打都要取消仍在讀取的片段。
  async function watch(contrast:boolean) {
    const pair=clips[id]
    if (!menu.open || examples.hidden || !pair || request) return
    const ticket=request=new AbortController()
    error.hidden=true
    demo.disabled=control.disabled=true
    try {
      const { terrainExample }=await import('./terrain-example.ts')
      if (request!==ticket) return
      const clip=await terrainExample(id,contrast,ticket.signal)
      if (request!==ticket || !menu.open) return
      applyQuality()
      menu.close()
      play({ id, clip, at:pair.at, label:contrast?pair.control:pair.technique, done() {
        quality.value=detail.value
        reflect()
        menu.showModal()
        const from = contrast ? control : demo
        from.focus({preventScroll:true})
      } })
    } catch {
      if (ticket===request) error.hidden=false
    } finally {
      if (ticket===request) {
        request=undefined
        demo.disabled=control.disabled=false
      }
    }
  }
  demo.onclick=()=>watch(false)
  control.onclick=()=>watch(true)
  el('terrainGo').onclick = ()=>{
    if (!menu.open || !Object.hasOwn(levels,level.value)) return
    const next = choice()
    if (!getTerrain(id).seats.includes(next.seats)) return
    cancel()
    applyQuality()
    menu.close()
    start(next)
  }
  return (previous: TerrainChoice | undefined, multi:boolean, difficulty:Level)=>{
    home=!previous
    id = previous?.id ?? terrainIds[0]
    base = previous?.seed ?? 42
    preferred = previous?.seats ?? (multi ? 4 : 2)
    level.value = previous?.level ?? difficulty
    seed.value = previous?.roll ? 'next' : 'same'
    quality.value = detail.value
    reflect()
    menu.showModal()
    menu.scrollTop = 0
    cards.find(card=>card.map.id===id)?.button.focus({ preventScroll:true })
  }
}
