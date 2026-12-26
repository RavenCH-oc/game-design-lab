import { createState, createTrial, radii, type Brake, type MapId, type Mode, type Start, type Snapshot } from '../index.ts'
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
  function restore() {
    radius.value = 'A'
    strategy.value = 'original'
    fixed.checked = false
  }
  restore()
  el('restoreDuel').onclick = () => { restore(); change() }
  for (const item of [radius, strategy, fixed]) item.onchange = change
  function prepare(active: boolean, mode: Mode, map: MapId, start: Start) {
    // 只有進入新版單人對戰時預選候選。重賽、改圖與換對手不重新套用。
    if (!active || start!==current) {
      restore()
      if (active && start==='duel') radius.value = 'B'
    }
    current = active ? start : undefined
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
    if (fixed.checked) { seed = 42; start = 'throw' }
    return r === radii.A && tactics === 'original' ?
      createState(seed,start,brake,mapId === 'island-3' ? undefined : mapId) :
      createTrial(seed,start,brake,mapId,{radius:r,tactics})
  }
  function caption(view: Snapshot) {
    if (current!=='duel' && !view.trial) return ''
    const name=duelCaption(view)
    const flags=[fixed.checked?'定點':'',view.trial?.tactics==='commit'?'新策略':''].filter(Boolean)
    return flags.length ? name.split(' · ')[0]+' · '+flags.join(' ') : name
  }
  return { prepare, begin, caption, get fixed() { return fixed.checked } }
}
