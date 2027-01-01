import assert from 'node:assert/strict'
import { player } from '../core/engine.ts'
import { bounds, ground, preview } from '../core/geometry.ts'
import { getMap } from '../core/maps.ts'
import { skyRegion, type SkyRegion } from '../core/sky.ts'
import type { Pit } from '../core/terrain.ts'
import type { Event, Frame, Impact, Seat, State, Vec } from '../core/types.ts'

export type Log = { states:State[], frames:Frame[], events:Event[][], impacts:Impact[][] }

// 只從命中開始追蹤，不把終局時仍空手者補成取回。死亡重設的 held 也不算取回。
function windowFor(log: Log, index: number, launch: number, first: Impact, opening: boolean) {
  const { states, events, impacts } = log
  const { id, phase } = first
  const start = states[index+1]!
  const viable = start.players.length === 4 && !start.result && !player(start,id).dead
  const row = {
    owner:id, launch, hit:index+1, phase, targets:first.targets.join(''), first:+opening, risk:+viable,
    second:0, others:'', blocked:'', blockedAt:0, harmless:0, kicks:0, recovery:'', death:'', outcome:'', lag:0,
  }
  for (let i=index; i<events.length; i++) {
    const p = player(states[i]!,id), after = states[i+1]!, q = player(after,id)
    const own = events[i]!.filter(e => 'id' in e && e.id===id)
    const next = impacts[i]!.find(e=>e.id===id)
    if (i>index && next) {
      assert.ok(!row.second && start.hitRule==='return' && phase==='out' && next.phase==='back')
      assert.ok(!next.targets.some(target=>first.targets.includes(target)))
      row.second = i+1
      row.others = next.targets.join('')
    }
    if (i>index && own.some(e=>e.type==='action' && e.kind==='kick')) row.kicks++
    if (q.blade.harmless) row.harmless++
    const recovery = own.find(e=>e.type==='catch' || e.type==='pickup' || e.type==='recalled')
    const death = own.find(e=>e.type==='death')?.cause
    if (start.hitRule==='return' && p.blade.phase==='back') {
      // parry 的 id 是防守者。B 只能因牆或格擋落地，先找這把鏢自己的落地證據。
      if (own.some(e=>e.type==='wall')) row.blocked = 'wall'
      else if (q.blade.phase==='down' || own.some(e=>e.type==='shore' || e.type==='pickup')) {
        assert.ok(events[i]!.some(e=>e.type==='parry'))
        row.blocked = 'parry'
      }
      if (row.blocked) row.blockedAt = i+1
    }
    if (!recovery && !death && !after.result) {
      assert.notEqual(q.blade.phase,'held')
      continue
    }
    row.recovery = recovery?.type ?? ''
    row.death = death ?? ''
    row.lag = i-index
    // 第一次命中的受擊者都在命中刻出局。此後仍能出手擊殺的只有其他席。
    row.outcome = !death ? (recovery ? 'rearmed' : 'end') :
      i===index ? 'mutual' : recovery ? 'tie' :
      ['out','back','slash','kick'].includes(death) ? 'third' : 'other'
    return row
  }
  throw Error('未結算的投手觀察窗')
}

export type Exposure = ReturnType<typeof windowFor>

export function exposures(log: Log) {
  const result: Exposure[] = []
  const launches = new Map<Seat,number>()
  const seen = new Set<Seat>()
  for (const [i,batch] of log.events.entries()) {
    for (const e of batch) if (e.type==='launch') {
      launches.set(e.id,i+1)
      seen.delete(e.id)
    }
    for (const hit of log.impacts[i]!) {
      const launch = launches.get(hit.id)
      assert.ok(launch && launch<i+1 && hit.targets.length)
      for (const target of hit.targets) {
        assert.ok(batch.some(e=>e.type==='death' && e.id===target))
      }
      if (seen.has(hit.id)) continue
      seen.add(hit.id)
      result.push(windowFor(log,i,launch,hit,!result.length || result[0]!.hit===i+1))
    }
  }
  assert.equal(result.length + result.filter(h=>h.second).length, log.impacts.flat().length)
  return result
}

function opposite(a: Vec, b: Vec, h: Pit) {
  return (Math.min(a.x,b.x)<=h.left && Math.max(a.x,b.x)>=h.right) ||
    (Math.min(a.y,b.y)<=h.top && Math.max(a.y,b.y)>=h.bottom)
}

// 只把落地刻末仍活著的角色算成跨越成功。衝刺前預覽沒有讀取對手本刻的輸入。
function crossings({ states,frames,events }: Log) {
  const id = states[0]!.mapId, holes = getMap(id).holes
  const data = { dashes:0, fixes:0, missed:0, crossed:0, planned:0, arrived:0, diedInTransit:0,
    interrupted:0, endedInTransit:0, direct:0, on:0, ready:0, off:0, via:0, islandWait:0 }
  for (const p of states[0]!.players) {
    let from = p.pos, origin: SkyRegion | undefined, planned: SkyRegion | undefined, waiting = 0
    let counted = false
    const pits = new Set<Pit>()
    for (const [i,batch] of events.entries()) {
      const prev = player(states[i]!,p.id), q = player(states[i+1]!,p.id)
      if (prev.dead) break
      if (id==='sky-1') {
        waiting = !prev.dash && prev.cooldown<=1 && skyRegion(prev.pos)==='center' ? waiting+1 : 0
        if (waiting===1 && !counted) { data.ready++; counted=true }
        data.islandWait = Math.max(waiting,data.islandWait)
      }
      const died = batch.some(e=>e.type==='death' && e.id===p.id)
      if (prev.dash) for (const h of holes) {
        const { x,y } = prev.pos
        if (x>h.left && x<h.right && y>h.top && y<h.bottom) pits.add(h)
      }
      for (const e of batch) {
        if (!('id' in e) || e.id!==p.id) continue
        if (e.type==='action' && e.kind==='dash') {
          from = prev.pos
          pits.clear()
          data.dashes++
          if (id==='sky-1') {
            const command = frames[i]![p.id]?.action
            assert.ok(command?.kind==='dash')
            const landing = preview(from,command.dir,i,id)
            const region = landing.how==='fall' ? undefined : skyRegion(landing.pos)
            planned = region!==skyRegion(from) ? region : undefined
            if (planned) data.planned++
          }
        }
        if (e.type!=='land') continue
        if (e.how==='fix') data.fixes++
        if (e.how==='fall') data.missed++
        if (e.how==='fall' || died) continue
        if ([...pits].some(h=>opposite(from,q.pos,h))) data.crossed++
        if (id!=='sky-1') continue
        assert.ok(ground(q.pos,bounds(i+1,id),id))
        const a = skyRegion(from), b = skyRegion(q.pos)
        assert.ok(a && b)
        if (a===b) continue
        if (b==='center') {
          data.on++
          origin = a
          counted = false
        } else if (a==='center') {
          data.off++
          if (origin && b!==origin) data.via++
          origin = undefined
        } else data.direct++
      }
      if (planned && (died || !q.dash || states[i+1]!.result)) {
        if (died) data.diedInTransit++
        else if (q.dash) data.endedInTransit++
        else if (skyRegion(q.pos)===planned && batch.some(e=>e.type==='land' && e.id===p.id)) data.arrived++
        else data.interrupted++
        planned = undefined
      }
    }
  }
  assert.equal(data.planned,data.arrived+data.diedInTransit+data.interrupted+data.endedInTransit)
  assert.ok(data.via<=data.off && data.off<=data.ready && data.ready<=data.on)
  return data
}

export function observe(log: Log) {
  const { states,events } = log
  const last = states.at(-1)!
  const hit = exposures(log)
  const counts = {
    throws:0, launches:0, crowded:0, slashes:0, kicks:0, parries:0, pushes:0, firstAttack:0, longestGap:0,
    active:0, multi:0, early:0, before:0, out:0, back:0, slash:0, kick:0, walk:0, dash:0, body:0, collapse:0,
  }
  const acted = new Set<Seat>(), deaths: string[] = []
  let recent = 0
  for (const [i,batch] of events.entries()) {
    const live = states[i]!.players.filter(p=>!p.dead).length
    counts.active += live
    if (live>=3) counts.multi += live
    for (const e of batch) {
      if (e.type==='action' && (e.kind==='slash' || e.kind==='throw' || e.kind==='kick')) {
        counts[e.kind==='slash' ? 'slashes' : e.kind==='throw' ? 'throws' : 'kicks']++
        counts.firstAttack ||= i+1
        counts.longestGap = Math.max(counts.longestGap,i-recent)
        recent = i+1
        acted.add(e.id)
      }
      if (e.type==='launch') {
        counts.launches++
        if (live>=3) counts.crowded++
      }
      if (e.type==='parry') counts.parries++
      if (e.type==='push') counts.pushes++
      if (e.type==='death') {
        const reason = e.cause==='fall' ? e.fallKind : e.cause
        assert.ok(reason && reason!=='leave')
        counts[reason]++
        counts.early += +(i<120)
        counts.before += +!acted.has(e.id)
        deaths.push([i+1,e.id,reason].join(':'))
      }
      assert.notEqual(e.type,'turn')
    }
  }
  counts.longestGap = Math.max(counts.longestGap,last.tick-recent)
  const row = {
    ticks:last.tick, winner:last.result!.winner ?? 'draw', reason:last.result!.reason,
    deaths:deaths.join('|'), acted:acted.size, ...counts, ...crossings(log),
    hits:hit.length, firstBack:hit.filter(h=>h.phase==='back').length,
    chain:hit.filter(h=>h.second).length, risk:hit.filter(h=>h.risk).length,
    third:hit.filter(h=>h.outcome==='third').length,
  }
  assert.ok(row.third<=row.risk && row.hits<=row.launches && row.arrived<=row.planned)
  return { row,hit }
}
