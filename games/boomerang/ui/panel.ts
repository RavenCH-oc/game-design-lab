import { defaultBrake, isBrake, type Brake } from '../index.ts'
import { touchDefaults, type TouchSettings } from './gesture.ts'
import { el } from './input.ts'
import { statistics, summary } from './stats.ts'

export function preferences(inProgress: () => boolean, changed: () => void) {
  const stats = statistics()
  const controls = { ...touchDefaults }
  let brake: Brake = defaultBrake
  const fields = el<HTMLFieldSetElement>('preferences')
  const group = el<HTMLSelectElement>('group')
  const select = (name: string) => el<HTMLSelectElement>(name)
  function renderNumbers() {
    const current = stats.groups.get(group.value)
    el('selectedGroup').textContent = group.value
    el('numbers').replaceChildren(...(current ? summary(current) : []).flatMap(([title, value]) => {
      const dt = document.createElement('dt'), dd = document.createElement('dd')
      dt.textContent = title
      dd.textContent = value
      return [dt, dd]
    }))
  }
  // 對照只暫時使用共同操作。退出時復原使用者原先在本頁的設定。
  let saved:{brake:Brake,controls:TouchSettings}|undefined
  function lockSeries(active:boolean) {
    if (active && !saved) {
      saved={brake,controls:{...controls}}
      brake=defaultBrake
      Object.assign(controls,touchDefaults)
    } else if (!active && saved) {
      brake=saved.brake
      Object.assign(controls,saved.controls)
      saved=undefined
    }
    reflect()
    fields.disabled=active || inProgress()
  }
  function refresh() {
    fields.disabled = !!saved || inProgress()
    el('preferenceNote').textContent = saved ? '遠近戰對照固定急停、標準搖桿、近戰按下朝敵、衝刺拖放。' : fields.disabled ? '本局設定已鎖定，重開後可調。' :
      '雙方共用煞車。操作設定只在本頁有效。'
    const rows = [...stats.groups].reverse()
    el('gameCount').textContent = rows.reduce((n, [, row]) => n + row.counts.games, 0) + ' 場'
    el('emptyStats').hidden = !!rows.length
    group.hidden = !rows.length
    group.replaceChildren(...rows.map(([name]) => new Option(name, name)))
    renderNumbers()
  }
  function reflect() {
    select('brake').value = brake
    select('sensitivity').value = controls.sensitivity
    select('meleeMode').value = controls.melee
    select('dashMode').value = controls.dash
  }
  reflect()
  for (const field of fields.querySelectorAll('select')) field.onchange = () => {
    field.blur()
    if (saved || inProgress()) { reflect(); return }
    const next = select('brake').value
    if (isBrake(next)) brake = next
    controls.sensitivity = select('sensitivity').value as TouchSettings['sensitivity']
    controls.melee = select('meleeMode').value as TouchSettings['melee']
    controls.dash = select('dashMode').value as TouchSettings['dash']
    changed()
  }
  group.onchange = renderNumbers
  el('clearStats').onclick = () => {
    stats.reset(inProgress())
    refresh()
  }
  return { stats, controls, refresh, lockSeries, get brake() { return brake } }
}
