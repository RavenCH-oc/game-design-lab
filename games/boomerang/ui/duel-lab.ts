import { createState, createTrial, radii, type Brake, type MapId, type Mode, type Start } from '../index.ts'
import { el } from './input.ts'

// 僅局前讀取。切入四席、經典或連線立即清除，沒有網址或儲存偏好。
export function duelLab(change: () => void) {
  const radius = el<HTMLSelectElement>('radius'), strategy = el<HTMLSelectElement>('strategy')
  const fixed = el<HTMLInputElement>('fixedDuel')
  function restore() {
    radius.value = 'A'
    strategy.value = 'original'
    fixed.checked = false
  }
  restore()
  el('restoreDuel').onclick = () => { restore(); change() }
  for (const item of [radius, strategy, fixed]) item.onchange = change
  function prepare(active: boolean, mode: Mode, map: MapId, start: Start) {
    if (!active) restore()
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
  function caption() {
    if (radius.value === 'A' && strategy.value === 'original' && !fixed.checked) return ''
    return [radius.value, strategy.value === 'commit' ? '新策略' : '原策略', fixed.checked ? '定點' : ''].filter(Boolean).join(' · ')
  }
  return { prepare, begin, caption, get fixed() { return fixed.checked } }
}
