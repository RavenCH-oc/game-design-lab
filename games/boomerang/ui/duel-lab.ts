import { createState, createTrial, radii, type Brake, type MapId, type Mode, type Start, type Snapshot } from '../index.ts'
import { heights, planeCaption, type Plane } from './plane.ts'
import { el } from './input.ts'

export function duelCaption(view: Snapshot) {
  const r = view.trial?.radius ?? radii.A
  const name = r===radii.B ? 'B 候選' : r===radii.C ? 'C 對照' : 'A 原版'
  return name+' · '+r.toFixed(2)+' m'
}

export function beyondReach(distance: number, range: number, view: Snapshot) {
  return distance > range + (view.trial?.radius ?? radii.A)
}

// 僅局前讀取。切入四席、經典或連線立即清除，沒有網址或儲存偏好。
export function duelLab(change: () => void) {
  const radius = el<HTMLSelectElement>('radius'), strategy = el<HTMLSelectElement>('strategy')
  const fixed = el<HTMLInputElement>('fixedDuel')
  let current: Start | undefined
  let plane:Plane|undefined
  const modes=Object.keys(heights) as Plane[]
  const note=el('planeNote'), intro=note.textContent
  let shown=''
  function reflect(depth:boolean) {
    const key=(plane ?? 'off')+depth
    if (key===shown) return
    shown=key
    // 純 2D 保留原逐步練習面板。比較中失去 WebGL 仍顯示 P0 提示和退出鍵。
    el('planes').hidden=!plane && !depth
    el('planeEntry').hidden=!!plane
    el('planeChoices').hidden=!plane
    radius.disabled=strategy.disabled=!!plane
    note.textContent=!plane ? intro : (depth ? '比較高度' : '2D 已回到 P0，瞄準同步回到地面')+' · B 0.58 m · 原策略 · 種子 42'
    for (const mode of modes) {
      const b=el<HTMLButtonElement>(mode)
      b.disabled=!depth && mode!=='P0'
      b.setAttribute('aria-pressed',String((depth?plane:'P0')===mode))
    }
  }
  function enter() {
    radius.value='B'
    strategy.value='original'
    plane='P0'
    change()
  }
  el('enterPlane').onclick=enter
  el('leavePlane').onclick=()=>{ plane=undefined; change() }
  for (const mode of modes) el(mode).onclick=()=>{
    if (plane) { plane=mode; change() }
  }
  function restore() {
    plane=undefined
    radius.value = 'A'
    strategy.value = 'original'
    fixed.checked = false
  }
  restore()
  el('restoreDuel').onclick = () => { restore(); change() }
  for (const item of [radius, strategy, fixed]) item.onchange = change
  function prepare(active: boolean, mode: Mode, map: MapId, start: Start, depth:boolean) {
    // 只有進入新版單人對戰時預選候選。重賽、改圖與換對手不重新套用。
    if (!active || start!==current) {
      restore()
      if (active && start==='duel') radius.value = 'B'
    }
    current = active ? start : undefined
    if (plane) {
      radius.value='B'
      strategy.value='original'
    }
    reflect(depth)
    const eligible = mode === 'hard' || mode === 'master'
    const match = start === 'duel' && map === 'harbor-1'
    el('strategyChoice').hidden = !eligible
    if (!eligible) strategy.value = 'original'
    el('fixedChoice').hidden = !match
    if (!match) fixed.checked = false
  }
  function begin(seed: number, start: Start, brake: Brake, mapId: MapId) {
    const r = radii[radius.value as keyof typeof radii]
    const tactics = strategy.value === 'commit' ? 'commit' : 'original'
    if (plane) seed=42
    if (fixed.checked) { seed = 42; start = 'throw' }
    return r === radii.A && tactics === 'original' ?
      createState(seed,start,brake,mapId === 'island-3' ? undefined : mapId) :
      createTrial(seed,start,brake,mapId,{radius:r,tactics})
  }
  function caption(view: Snapshot,depth:boolean) {
    if (plane) return planeCaption(plane,depth,true)
    if (current!=='duel' && !view.trial) return ''
    const name=duelCaption(view)
    const flags=[fixed.checked?'定點':'',view.trial?.tactics==='commit'?'新策略':''].filter(Boolean)
    return flags.length ? name.split(' · ')[0]+' · '+flags.join(' ') : name
  }
  return { prepare, begin, caption, enter, reflect, get plane() { return plane }, get fixed() { return fixed.checked } }
}
