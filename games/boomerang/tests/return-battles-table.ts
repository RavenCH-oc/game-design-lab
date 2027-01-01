import assert from 'node:assert/strict'
import { quantile } from './terrain-battles-table.ts'
import type { Field, Hit, Row, Rule } from './return-battles-run.ts'

const round = (n: number) => +n.toFixed(3)
const ratio = (n: number, d: number) => d ? round(n/d) : ''
const median = (xs: number[]) => quantile(xs,0.5) ?? ''
const groups = ['normal','master','mixed']
const seeds = (items: {seed:number}[]) => new Set(items.map(r=>r.seed)).size
const subset = (r: {group:number}, key: string) => key==='all' || groups[r.group%3]===key

export function summary(rows: Row[], hits: Hit[]) {
  const panels = new Map(rows.map(r=>[r.id+r.rule,r]))
  return [...panels.values()].flatMap(({ id,rule,seats }) => ['all',...groups].map(group => {
    const selected = (r: Row|Hit) => r.id===id && r.rule===rule && subset(r,group)
    const cohort = rows.filter(selected), n = cohort.length
    const shots = hits.filter(selected), risk = shots.filter(h=>h.risk)
    const recovered = risk.filter(h=>h.outcome==='rearmed')
    const sum = (f:(r: Row)=>number) => cohort.reduce((s,r)=>s+f(r),0)
    const lags = recovered.map(h=>h.lag), lengths = cohort.map(r=>r.ticks)
    const outcome = (status:string) => risk.filter(h=>h.outcome===status).length
    const melee = sum(r=>r.slashes+r.kicks)
    assert.equal(shots.length,sum(r=>r.hits))
    assert.equal(risk.length,recovered.length+outcome('third')+outcome('other')+outcome('tie')+outcome('end'))
    return { id,rule,seats,group,seeds:seeds(cohort),n,
      p50:round(quantile(lengths,0.5)!/60), p95:round(quantile(lengths,0.95)!/60), max:round(Math.max(...lengths)/60),
      allActed:sum(r=>+(r.acted===seats)), early:sum(r=>r.early), before:sum(r=>r.before),
      quiet:sum(r=>+(r.longestGap>=300)), time:sum(r=>+(r.reason==='time')),
      throws:sum(r=>r.throws), launches:sum(r=>r.launches), per10:ratio(sum(r=>r.launches)*600,sum(r=>r.active)),
      crowded:sum(r=>r.crowded), crowdedPer10:ratio(sum(r=>r.crowded)*600,sum(r=>r.multi)),
      melee, meleeShare:ratio(melee,melee+sum(r=>r.throws)), parries:sum(r=>r.parries), pushes:sum(r=>r.pushes),
      out:sum(r=>r.out), back:sum(r=>r.back), slash:sum(r=>r.slash), kick:sum(r=>r.kick),
      walk:sum(r=>r.walk), dash:sum(r=>r.dash), body:sum(r=>r.body), collapse:sum(r=>r.collapse),
      hits:shots.length, firstBack:sum(r=>r.firstBack), chain:sum(r=>r.chain),
      harmless:shots.filter(h=>h.harmless).length, hitWall:shots.filter(h=>h.blocked==='wall').length,
      hitParry:shots.filter(h=>h.blocked==='parry').length, hitKick:shots.filter(h=>h.kicks).length,
      risk:risk.length, rearmed:recovered.length, zero:lags.filter(n=>n===0).length, lagP50:median(lags),
      by30:lags.filter(n=>n<=30).length, by60:lags.filter(n=>n<=60).length,
      third:outcome('third'), tie:outcome('tie'), other:outcome('other'), end:outcome('end'),
      dashes:sum(r=>r.dashes), fixes:sum(r=>r.fixes), missed:sum(r=>r.missed), crossed:sum(r=>r.crossed),
      planned:sum(r=>r.planned), arrived:sum(r=>r.arrived), diedInTransit:sum(r=>r.diedInTransit),
      interrupted:sum(r=>r.interrupted), endedInTransit:sum(r=>r.endedInTransit), direct:sum(r=>r.direct),
      on:sum(r=>r.on), ready:sum(r=>r.ready), off:sum(r=>r.off), via:sum(r=>r.via),
      wait:Math.max(...cohort.map(r=>r.islandWait)),
    }
  }))
}

// 配對局先求差，再按種子合併換邊或輪席。早死和總時長也會改變全局投擲量。
export function pairs(rows: Row[]) {
  const result = []
  function compare(id: Field, rule: Rule, ref: Field, base: Rule) {
    const a = rows.filter(r=>r.id===ref && r.rule===base)
    const b = rows.filter(r=>r.id===id && r.rule===rule)
    if (!b.length) return
    assert.equal(a.length,b.length)
    const bySeed = new Map<number,number>()
    for (const [i,r] of a.entries()) {
      const q = b[i]!
      for (const key of ['seed','rotation','modes','strategies'] as const) assert.equal(r[key],q[key])
      bySeed.set(q.seed,(bySeed.get(q.seed) ?? 0)+q.launches-r.launches)
    }
    const deltas = [...bySeed.values()]
    const diff = (f:(r:Row)=>number) => b.reduce((s,r,i)=>s+f(r)-f(a[i]!),0)
    return {
      base:ref+'-'+base, candidate:id+'-'+rule, n:b.length, seeds:deltas.length,
      launches:diff(r=>r.launches), crowded:diff(r=>r.crowded), up:deltas.filter(n=>n>0).length,
      same:deltas.filter(n=>!n).length, down:deltas.filter(n=>n<0).length,
      meanSeconds:round(diff(r=>r.ticks)/(60*b.length)), early:diff(r=>r.early),
      before:diff(r=>r.before), allActed:diff(r=>+(r.acted===r.seats)),
      kicks:diff(r=>r.kicks), slashes:diff(r=>r.slashes), falls:diff(r=>r.walk+r.dash), chain:diff(r=>r.chain),
    }
  }
  for (const id of new Set(rows.map(r=>r.id))) {
    const change = compare(id,'return',id,'drop')
    if (change) result.push(change)
    if (id==='altar-3' || id==='sky-1') for (const rule of ['S2','drop','return'] as const) {
      const map = compare(id,rule,'altar-1',rule)
      if (map) result.push(map)
    }
  }
  return result
}

export function firstHits(rows: Row[], hits: Hit[]) {
  return [...new Set(rows.map(r=>r.id))].flatMap(id=>['all',...groups].map(group=>{
    const select = (rule:Rule) => hits.filter(h=>h.id===id && h.rule===rule && h.first && h.risk && subset(h,group))
    const a = select('drop'), b = select('return'), deltas: number[] = []
    const recovered = (list:Hit[],limit=Infinity) => list.filter(h=>h.outcome==='rearmed' && h.lag<=limit)
    let onlyA = 0, onlyB = 0, bothThird = 0
    assert.equal(a.length,b.length)
    for (const [i,x] of a.entries()) {
      const y = b[i]!
      for (const key of ['seed','rotation','owner','launch','hit','targets','phase'] as const) assert.equal(x[key],y[key])
      if (x.outcome==='rearmed' && y.outcome==='rearmed') deltas.push(y.lag-x.lag)
      if (x.outcome==='third' && y.outcome==='third') bothThird++
      else if (x.outcome==='third') onlyA++
      else if (y.outcome==='third') onlyB++
    }
    return { id,group,seeds:seeds(a),n:a.length, drop30:recovered(a,30).length, return30:recovered(b,30).length,
      drop60:recovered(a,60).length, return60:recovered(b,60).length, dropTotal:recovered(a).length,
      returnTotal:recovered(b).length, dropP50:median(recovered(a).map(h=>h.lag)), returnP50:median(recovered(b).map(h=>h.lag)),
      both:deltas.length, lagDeltaP50:median(deltas), dropFaster:deltas.filter(n=>n>0).length,
      returnFaster:deltas.filter(n=>n<0).length, onlyDropThird:onlyA, onlyReturnThird:onlyB, bothThird }
  }))
}
