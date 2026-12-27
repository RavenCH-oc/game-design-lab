import { createSeries, seriesIds, type Series, createState, createTrial, radii, type Brake, type MapId, type Mode, type Start, type Snapshot } from '../index.ts'
import { heights, planeCaption, type Plane } from './plane.ts'
import { masterMode, type MasterMode } from './master.ts'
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
const names = {S0:'基準', S1:'鏢速', S2:'折返', S3:'格擋', S4:'組合'}
const hints = {
  S0:'原速投出，飛到底自動返回。格擋後同一刀仍能斬殺。',
  S1:'去程快 20%，射程仍是 7.2 m。自然返回，格擋後仍能斬殺。',
  S2:'原速。離手滿 0.2 秒，再按投擲可提前折返。停 0.05 秒後追向你，移動可改回程。',
  S3:'原速，自然返回。揮砍擋下來鏢後，這一刀只能防守。下一刀恢復。',
  S4:'去程快 20%。離手滿 0.2 秒再按投擲，停 0.05 秒後返航。擋鏢後這一刀只能防守。',
}

export function duelLab(change: () => void, editable:()=>boolean) {
  const radius = el<HTMLSelectElement>('radius'), strategy = el<HTMLSelectElement>('strategy')
  const fixed = el<HTMLInputElement>('fixedDuel')
  const seedMode=el<HTMLSelectElement>('seedMode')
  let series:Series|undefined
  let master:MasterMode|undefined
  for (const choice of ['M0','M1'] as const) el(choice).onclick=()=>{
    if (!editable() || !master || master===choice) return
    master=choice
    change()
  }
  let current: Start | undefined
  let plane:Plane|undefined
  const modes=Object.keys(heights) as Plane[]
  const note=el('planeNote'), intro=note.textContent
  let shown=''
  function reflect(depth:boolean) {
    const key=(series ?? plane ?? 'off')+depth+(master ?? '')
    if (key===shown) return
    shown=key
    el('seriesPanel').hidden=!series
    el('legacyDuel').hidden=!!series
    el('masterTrial').hidden=el('masterExamples').hidden=!master
    for (const choice of ['M0','M1']) el(choice).setAttribute('aria-pressed',String(master===choice))
    el('masterHint').textContent=master==='M1'
      ? '大師仍會逼近，但不能揮砍或格擋。禁刀計數含重複嘗試，你的攻擊不受限。'
      : '大師照常揮砍和格擋。試著在他投出後側衝、偏投，再把他踢進回程線。'
    if (series) {
      el('seriesNote').textContent=hints[series]
      el('seriesLocks').textContent=(depth?'P2 胸口':'2D P0 地面')+' · B 0.58 m · 原策略 · C150'
      for (const id of seriesIds) el(id).setAttribute('aria-pressed',String(id===series))
    }
    // 純 2D 保留原逐步練習面板。比較中失去 WebGL 仍顯示 P0 提示和退出鍵。
    el('planes').hidden=!plane && !depth
    el('planeEntry').hidden=!!plane
    el('planeChoices').hidden=!plane
    radius.disabled=strategy.disabled=!!plane || !!series
    fixed.disabled=!!series
    note.textContent=!plane ? intro : (depth ? '比較高度' : '2D 已回到 P0，瞄準同步回到地面')+' · B 0.58 m · 原策略 · 種子 42'
    for (const mode of modes) {
      const b=el<HTMLButtonElement>(mode)
      b.disabled=!depth && mode!=='P0'
      b.setAttribute('aria-pressed',String((depth?plane:'P0')===mode))
    }
  }
  function compare(id:Series) {
    if (!editable() || current!=='duel') return
    plane=undefined
    fixed.checked=false
    series=id
    change()
  }
  for (const id of seriesIds) el(id).onclick=()=>compare(id)
  el('enterSeries').onclick=()=>compare('S0')
  el('leaveSeries').onclick=()=>{
    if (!editable()) return
    series=undefined
    seedMode.value='normal'
    change()
  }
  seedMode.onchange=()=>{ seedMode.blur(); change() }
  function enter() {
    if (series || !editable()) return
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
    series=undefined
    seedMode.value='normal'
    plane=undefined
    radius.value = 'A'
    strategy.value = 'original'
    fixed.checked = false
  }
  restore()
  el('restoreDuel').onclick = () => { if (editable()) { restore(); change() } }
  for (const item of [radius, strategy, fixed]) item.onchange = change
  function prepare(active: boolean, mode: Mode, map: MapId, start: Start, depth:boolean) {
    // 只有進入新版單人對戰時預選候選。重賽、改圖與換對手不重新套用。
    if (!active || start!==current) {
      restore()
      if (active && start==='duel') series='S0'
    }
    current = active ? start : undefined
    master=masterMode(series,mode,start,master)
    el('enterSeries').hidden=current!=='duel'
    if (series) el('menu').dataset.series=series
    else delete el('menu').dataset.series
    if (plane || series) {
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
    if (series) {
      const actual=seedMode.value==='same' ? 42 : seed
      el('seedLabel').textContent='種子 '+actual
      return createSeries(actual,start,mapId,series)
    }
    const r = radii[radius.value as keyof typeof radii]
    const tactics = strategy.value === 'commit' ? 'commit' : 'original'
    if (plane) seed=42
    if (fixed.checked) { seed = 42; start = 'throw' }
    return r === radii.A && tactics === 'original' ?
      createState(seed,start,brake,mapId === 'island-3' ? undefined : mapId) :
      createTrial(seed,start,brake,mapId,{radius:r,tactics})
  }
  function caption(view: Snapshot,depth:boolean) {
    if (series) return series+' '+names[series]+' · '+(depth?'P2':'2D P0')
    if (plane) return planeCaption(plane,depth,true)
    if (current!=='duel' && !view.trial) return ''
    const name=duelCaption(view)
    const flags=[fixed.checked?'定點':'',view.trial?.tactics==='commit'?'新策略':''].filter(Boolean)
    return flags.length ? name.split(' · ')[0]+' · '+flags.join(' ') : name
  }
  return { prepare, begin, caption, enter, reflect, get plane(): Plane|undefined { return series?'P2':plane }, get series(){ return series }, get master(){ return master }, get fixed() { return fixed.checked } }
}
