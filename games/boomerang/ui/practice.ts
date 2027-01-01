import { settings as c } from '../core/config.ts'
import type { Mode, Start } from '../index.ts'
import { dist } from '../core/geometry.ts'
import type { Recap } from './recap.ts'

type Advice = { tip: string, window?: { first: number, last: number } }
export function route(start: Start, level: Mode) {
  if (start === 'block') return level === 'fixed' ? '鏢到中線就揮砍' : '迎著來鏢揮砍'
  if (start === 'dash') return '衝出就接揮砍'
  return '朝對手投鏢'
}

// 只解讀已結束、雙方原地不動的第一鏢。曾經位移或改用別的對手就不推論時機。
// 以這局公開位置首次進入格擋範圍與實際命中刻反推，沒有額外執行 AI 或推進核心。
export function practiceAdvice(start: Start, level: Mode, tape: Recap): Advice | undefined {
  if (tape.first !== 0 || tape.last <= 0 || start === 'duel' || start === 'throw') return
  const end = tape.at(tape.last)
  const result = end.view.result
  if (!result || end.view.players.length !== 2 || result.winner === 'A') return
  if (start === 'dash') {
    if (level !== 'still' || !end.events.some(e=>e.type==='death' && e.id==='A' && e.fallKind==='body')) return
    const a = end.view.players[0]
    if (!a.dash || a.dash.dir.x <= 0) return
    const before = tape.last - (c.duration - a.dash.left)
    if (before < 0 || dist(tape.at(before).view.players[0].pos,{x:-c.starts.dash.x,y:c.starts.dash.y}) > 1e-9 ||
        dist(tape.at(before).view.players[1].pos,c.starts.dash) > 1e-9 ||
        !tape.at(before+1).events.some(e=>e.type==='action' && e.id==='A' && e.kind==='dash')) return
    if (result.reason === 'double') return {tip:'同刻出局 · 早一點接揮砍'}
    return {tip:a.stance?.kind === 'slash' ? '衝出去時，對準紅方揮砍' : '衝出就接揮砍，別等落地'}
  }
  if (level !== 'fixed' || result.reason !== 'out') return
  const [a0,b0] = tape.at(0).view.players
  let slash = 0, reach = 0, launches = 0
  for (let t = 1; t <= tape.last; t++) {
    const {view,events} = tape.at(t)
    const [a,b] = view.players
    if (dist(a.pos,a0.pos) || dist(b.pos,b0.pos) || a.blade.phase !== 'held') return
    for (const e of events) {
      if (e.type === 'launch' && e.id === 'B') launches++
      if (e.type === 'action' && e.id === 'A') {
        if (e.kind !== 'slash') return
        slash = t
      }
    }
    if (!reach && b.blade.phase === 'out' && dist(a.pos,b.blade.pos) <= c.block) reach = t
  }
  if (!reach || launches !== 1) return
  const first = reach - c.slashTicks + 1
  const tip = !slash ? '鏢到中線時，朝對手揮砍' : slash < first ?
    '揮砍早了 '+(first-slash)+' 刻 · 等鏢到中線' : '時機對了，朝來鏢方向揮砍'
  return { tip, window:{ first, last:tape.last } }
}
