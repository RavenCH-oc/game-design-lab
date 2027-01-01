import { canStart, canTurn, other, player, type DuelSeat, type LocalInput, type Snapshot, type Vec } from '../index.ts'
import { dist, unit, sub } from '../core/geometry.ts'

export type Plan = 'combo' | 'noKick' | 'natural' | 'center' | 'direct' | 'offset' | 'close' | 'repeat' | 'kite' | 'approach'
export type Pilot = { plan: Plan, delay?: number, angle?: number, turn?: number }

function rotate(d: Vec, angle: number) {
  const c = Math.cos(angle), s = Math.sin(angle)
  return { x:d.x*c-d.y*s, y:d.y*c+d.x*s }
}

// 只用公開角色與時序。t 是送招前世界刻，事件標記 t+1。
export function pilot(seat: DuelSeat, { plan, delay=9, angle=-0.2, turn=52 }: Pilot) {
  let signal: number | undefined, fired: number | undefined
  return (s: Snapshot): LocalInput => {
    const p=player(s,seat), q=player(s,other(seat)), t=s.tick
    const d=unit(sub(q.pos,p.pos)), gap=dist(p.pos,q.pos)
    const shoot=(angle:number, move?:Vec):LocalInput=>{
      const dir=rotate(d,angle)
      fired=t
      return {move,aim:dir,action:{kind:'throw',dir}}
    }
    if (plan==='close' || plan==='approach') {
      // 近距固定開局的同一投法，另測從一般出生點走近是否仍能出手。
      if (fired===undefined && gap<=4 && q.blade.phase==='held' && q.stance?.kind!=='throw' && canStart(p,'throw')) {
        return shoot(0.2,d)
      }
      return {move:d,aim:d,turn:fired!==undefined && t===fired+31 && canTurn(p,s.series) ? true:undefined}
    }
    // 另列退步再投。沿空線接近至 7 m，出手後退，回手再靠近。
    if (plan==='kite') {
      if (canStart(p,'recall')) return {aim:d,action:{kind:'recall',dir:d}}
      if (gap<=7 && canStart(p,'throw')) return shoot(angle)
      const move=p.blade.phase==='held' ? d : Math.abs(p.pos.x)<8 ? {x:-d.x,y:-d.y} : undefined
      if (canTurn(p,s.series)) return {move,aim:d,turn:true}
      if (gap<=1.25 && canStart(p,'kick')) return {move,aim:d,action:{kind:'kick',dir:d}}
      return {move,aim:d}
    }
    if (plan==='direct' || plan==='offset' || plan==='repeat') {
      const move=gap>3.8?d:undefined
      if (gap<=6 && canStart(p,'throw') && (plan==='repeat' || (fired===undefined && q.blade.phase==='held' && q.stance?.kind!=='throw'))) {
        return shoot(plan==='direct'?0:angle,move)
      }
      if (plan==='repeat') {
        if (canTurn(p,s.series) && p.blade.age>=22) return {move,aim:d,turn:true}
        if (canStart(p,'recall')) return {aim:d,action:{kind:'recall',dir:d}}
        if (gap<=1.25 && canStart(p,'kick')) return {move,aim:d,action:{kind:'kick',dir:d}}
      }
      return {move,aim:d}
    }
    if (signal===undefined && (q.stance?.kind==='throw' || q.blade.phase!=='held')) signal=t
    if (signal===undefined || t<signal+delay) return {aim:d,move:gap>3.8?d:undefined}
    const since=t-signal
    if (since===delay && canStart(p,'dash')) {
      const dir={x:-d.y,y:d.x}
      return {aim:dir,action:{kind:'dash',dir}}
    }
    if (since===21 && canStart(p,'throw')) return shoot(plan==='center'?0:angle,d)
    if (since===turn && plan!=='natural' && canTurn(p,s.series)) return {move:d,aim:d,turn:true}
    if (plan!=='noKick' && gap<=1.25 && canStart(p,'kick')) return {move:d,aim:d,action:{kind:'kick',dir:d}}
    return {move:d,aim:d}
  }
}
