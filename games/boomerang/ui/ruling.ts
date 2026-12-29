import { radii, type Passage, type DuelSeat } from '../index.ts'
import type { Recap } from './recap.ts'
import { el } from './input.ts'
import { isTerrainId } from '../core/terrain.ts'

export function closestTicks(tape: Recap, owner: DuelSeat) {
  const ticks: number[] = []
  let prior: Passage | undefined, best = Infinity
  for (let t=tape.first;t<=tape.last;t++) {
    const sample = tape.at(t).trace?.find(x=>x.owner===owner)
    if (sample && sample.phase!=='hover') {
      if (!prior || prior.phase!==sample.phase) { ticks.push(t); best = Infinity }
      if (sample.distance < best || sample.reason==='hit') {
        ticks[ticks.length-1] = t
        best = sample.distance
      }
    }
    prior = sample
  }
  return ticks
}

export function describePassage(sample: Passage, terrain=false) {
  const {phase, reason, distance, radius} = sample
  const leg = {out:'去程',back:'回程',hover:'停留'}[phase]
  const gap = distance-radius
  const why = reason==='clear' ?
    (gap>0.000005 ? '差 '+(gap*100).toFixed(2)+' cm' : '極近未判中') :
    {wall:terrain?'先撞牆':'先撞柱',parry:'被格擋',catch:'先接回',hit:'命中',hover:'無傷害'}[reason]
  return leg+' · '+why+'\n'+distance.toFixed(3)+' m ／ 界 '+radius.toFixed(2)+' m'
}

export function ruling(recent: Recap, resize: ()=>void) {
  let tape = recent
  const toggle = el('measure'), box = el('ruling'), owner = el('owner')
  const read = el('reading'), jump = el<HTMLButtonElement>('nearest')
  let id: DuelSeat = 'A', ticks: number[] = []
  function focus(on: DuelSeat) {
    id = on
    owner.textContent = tape!==recent ? id+' 席鏢' : id==='A' ? '我的鏢' : '對手鏢'
    ticks = closestTicks(tape,id)
    jump.disabled = !ticks.length
    resize()
  }
  function clear() {
    tape = recent
    box.hidden = toggle.hidden = true
    toggle.setAttribute('aria-pressed','false')
    document.body.classList.remove('measuring')
    ticks = []
  }
  function open(eligible: boolean, clip=recent) {
    clear()
    tape = clip
    toggle.hidden = !eligible
  }
  function measure() {
    if (!box.hidden) {
      open(true,tape)
      resize()
      return
    }
    tape.playing = false
    box.hidden = false
    toggle.setAttribute('aria-pressed','true')
    document.body.classList.add('measuring')
    const here = tape.at(tape.tick).trace
    const on = here?.find(x=>x.reason==='hit') ?? here?.[0]
    focus(on ? on.owner==='A' ? 'A' : 'B' : closestTicks(tape,'A').length ? 'A' : 'B')
  }
  toggle.onclick = measure
  owner.onclick = ()=>focus(id==='A'?'B':'A')
  jump.onclick = ()=>{
    if (ticks.length) tape.seek(ticks.find(t=>t>tape.tick) ?? ticks[0]!)
  }
  function frame() {
    if (box.hidden) return
    const point = tape.at(tape.tick)
    const sample = point.trace?.find(x=>x.owner===id)
    const actor = point.view.players[id==='A'?0:1]
    const phase = actor.stance?.kind==='throw' ? '蓄力中' :
      actor.blade.phase==='down' ? '落地無傷' : actor.blade.phase==='out' ? '剛離手' : '未飛行'
    const label = sample ? describePassage(sample,isTerrainId(point.view.mapId)) :
      phase+' · 界 '+(point.view.trial?.radius ?? radii.A).toFixed(2)+' m\n'+
      (ticks.length ? '按最近刻定位' : '片段無飛行')
    if (label!==read.textContent) read.textContent = label
    return sample
  }
  return { open, clear, frame, measure }
}
