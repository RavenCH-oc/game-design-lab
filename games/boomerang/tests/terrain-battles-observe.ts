import assert from 'node:assert/strict'
import { settings as c } from '../core/config.ts'
import { dist, sub, wall } from '../core/geometry.ts'
import { getMap } from '../core/maps.ts'
import { canTurn } from '../core/series.ts'
import type { Pit } from '../core/terrain.ts'
import type { Event, Fighter, Frame, Seat, State, Vec } from '../core/types.ts'

export const lane = (y: number) => y < -0.75 ? 'U' : y > 0.75 ? 'D' : 'C'
export const status = (p: Fighter) => p.blade.phase === 'held' ? 'held' : p.blade.phase === 'down' ? 'lost' : 'away'
const pack = (xs: readonly unknown[]) => xs.join('|')
const inPit = (p: Vec, h: Pit) => p.x > h.left && p.x < h.right && p.y > h.top && p.y < h.bottom
function oppositeBanks(a: Vec, b: Vec, h: Pit) {
  return (Math.min(a.x,b.x) <= h.left && Math.max(a.x,b.x) >= h.right) ||
    (Math.min(a.y,b.y) <= h.top && Math.max(a.y,b.y) >= h.bottom)
}
export type Heat = Map<string, number>

function mark(heat: Heat, p: Vec) {
  // 0.5 m 方格，鍵是格子左上角的半米整數座標，負方向也向下取整。
  const key = Math.floor(p.x * 2) + ',' + Math.floor(p.y * 2)
  heat.set(key, (heat.get(key) ?? 0) + 1)
}

export function observe(states: State[], history: Event[][], frames: Frame[], heat: Heat) {
  const start = states[0]!, end = states.at(-1)!, map = getMap(start.mapId), { holes } = map
  const gates = map.id === 'outpost-1' ? map.walls : undefined
  const tracked = new Map(start.players.map(p => [p.id, {
    threat: -Infinity, parry: -Infinity, attack: 0, launch: 0, dash: 0, action: 0, still: 0,
    canTurn: false, dropped: false, shotOverPit: false, opening: lane(p.pos.y),
    dashPit: new Set<Pit>(), dashStart: p.pos, bank: Math.sign(p.pos.x), north: Math.sign(p.pos.y), gate: '',
  }]))
  let recent = 0, lastSolo = '', first = ''
  const deaths: string[] = []
  const counts = {
    firstAttack: 0, firstFight: 0, firstDeath: 0, leadChanges: 0, longestGap: 0,
    throws: 0, launches: 0, turnChances: 0, turns: 0, walls: 0, catches: 0, parries: 0,
    ripostes: 0, slashes: 0, kicks: 0, pushes: 0, dashes: 0, fixes: 0, shores: 0,
    pickups: 0, recallStarts: 0, recalls: 0, interrupts: 0, out: 0, back: 0, slash: 0, kick: 0,
    body: 0, walk: 0, dash: 0, free: 0, collapse: 0, unknown: 0, beforeAttack: 0, early: 0,
    beforeAction: 0, pressed: 0, crossed: 0,
    blocked: 0, inRange: 0, blocked3: 0, inRange3: 0, melee: 0,
    upper: 0, middle: 0, lower: 0, acrossWater: 0, dashOverPit: 0, shotOverPit: 0,
    inner: 0, outer: 0,
    held: 0, lost: 0, away: 0, heldSwap: 0, lostSwap: 0, awaySwap: 0,
  }
  for (const [i, events] of history.entries()) {
    const s = states[i]!, next = states[i + 1]!, tick = i + 1
    const live = s.players.filter(p => !p.dead)
    const attacks: Seat[] = []
    for (const p of live) {
      const t = tracked.get(p.id)!, after = next.players.find(q => q.id === p.id)!
      const b = p.blade
      for (const q of live) {
        if (p === q) continue
        const d = dist(p.pos, q.pos)
        if (d <= 2 || (q.blade.phase === 'out' || q.blade.phase === 'back') && dist(q.blade.pos, p.pos) <= 2) {
          t.threat = tick
        }
        if (p.id > q.id) continue
        if (d <= c.slash && wall(p.pos, sub(q.pos, p.pos), 0, s.mapId).time === Infinity) counts.melee++
        if (d > c.range + (s.trial?.radius ?? c.radius + c.blade)) continue
        const blocked = +(wall(p.pos, sub(q.pos, p.pos), c.blade, s.mapId).time < 1)
        counts.inRange++
        counts.blocked += blocked
        if (tick <= 180) { counts.inRange3++; counts.blocked3 += blocked }
      }
      if (b.phase === 'down' && live.some(q => q !== p && q.blade.phase === 'held')) t.dropped = true
      if (!t.canTurn && canTurn(p, s.series) && !s.pending[p.id]) {
        counts.turnChances++
        t.canTurn = true
      }
      if (tick <= 180) t.opening = lane(p.pos.y)
      if (frames[i]![p.id]?.move && !p.dash && !after.dash && dist(p.pos,after.pos) < 0.001) {
        counts.pressed = Math.max(counts.pressed,++t.still)
      } else t.still = 0
      if (tick % 30 === 0) {
        const old = states[tick-30]!.players.find(q => q.id === p.id)!
        const group = status(old)
        counts[group]++
        if (lane(old.pos.y) !== lane(after.pos.y) && Math.abs(after.pos.y - old.pos.y) >= 1) counts[`${group}Swap`]++
      }
      // 位置由引擎的連續掃掠更新。跨線按 x 的符號變化，抵線後原路返回不算過線。
      const bank = Math.sign(after.pos.x), north = Math.sign(after.pos.y)
      let gate = ''
      if (gates && north && north !== t.north) {
        const x = p.pos.x + (after.pos.x - p.pos.x) * (-p.pos.y / (after.pos.y - p.pos.y))
        const w = gates.find(w => w.a.y === 0)!
        gate = Math.abs(x) < Math.min(Math.abs(w.a.x),Math.abs(w.b.x)) ? 'I' : 'O'
        t.north = north
      }
      if (bank && bank !== t.bank) {
        const y = p.pos.y + (after.pos.y - p.pos.y) * (-p.pos.x / (after.pos.x - p.pos.x))
        if (holes.some(h => inPit({ x: 0, y }, h))) counts.acrossWater++
        else if (y < -0.75) counts.upper++
        else if (y > 0.75) counts.lower++
        else counts.middle++
        if (gates && !gate) {
          const w = gates.find(w => w.a.x === 0)!
          gate = Math.abs(y) < Math.min(Math.abs(w.a.y),Math.abs(w.b.y)) ? 'I' : 'O'
        }
        t.bank = bank
      }
      if (gate) {
        counts[gate === 'I' ? 'inner' : 'outer']++
        t.gate ||= gate
      }
      if (p.dash) for (const h of holes) if (inPit(p.pos,h)) t.dashPit.add(h)
      if (b.phase === 'out' && !t.shotOverPit && holes.some(h => inPit(b.pos, h))) {
        t.shotOverPit = true
        counts.shotOverPit++
      }
    }
    for (const e of events) {
      if (!('id' in e)) continue
      const t = tracked.get(e.id)!
      const p = s.players.find(p => p.id === e.id)!
      if (e.type === 'action') {
        t.action ||= tick
        if (e.kind === 'dash') {
          counts.dashes++
          t.dash ||= tick
          t.dashStart = p.pos
          t.dashPit.clear()
        } else if (e.kind === 'recall') counts.recallStarts++
        else {
          attacks.push(e.id)
          t.attack ||= tick
          counts[e.kind === 'throw' ? 'throws' : e.kind === 'kick' ? 'kicks' : 'slashes']++
          if (tick - t.parry <= 60) counts.ripostes++
          t.parry = -Infinity
        }
      }
      if (e.type === 'launch') {
        t.canTurn = false
        t.shotOverPit = false
        t.launch ||= tick
        counts.launches++
      }
      if (e.type === 'turn') counts.turns++
      if (e.type === 'wall') counts.walls++
      if (e.type === 'catch') counts.catches++
      if (e.type === 'shore') counts.shores++
      if (e.type === 'pickup') counts.pickups++
      if (e.type === 'recalled') counts.recalls++
      if (e.type === 'interrupt') counts.interrupts++
      if (e.type === 'land' && e.how === 'fix') counts.fixes++
      if (e.type === 'land' && e.how !== 'fall' && t.dashPit.size) {
        counts.dashOverPit++
        const last = next.players.find(q => q.id === e.id)!
        if ([...t.dashPit].some(h => oppositeBanks(t.dashStart,last.pos,h))) counts.crossed++
      }
      if (e.type === 'parry') { counts.parries++; t.parry = tick }
      if (e.type === 'push') counts.pushes++
      // 格擋、踢中用守方、踢者的位置。武器淘汰用受擊者。踢落不重複加熱。
      if (e.type === 'parry' || e.type === 'push' ||
          e.type === 'death' && (e.cause === 'out' || e.cause === 'back' || e.cause === 'slash')) {
        counts.firstFight ||= tick
        mark(heat, p.pos)
      }
      if (e.type !== 'death') continue
      counts.firstDeath ||= tick
      counts.early += +(tick <= 120)
      counts.beforeAttack += +!t.attack
      counts.beforeAction += +!t.action
      deaths.push([tick, e.id, e.cause, e.fallKind].filter(Boolean).join(':'))
      if (e.cause === 'fall') {
        counts[e.fallKind ?? 'unknown']++
        if ((e.fallKind === 'walk' || e.fallKind === 'dash') && tick >= 30 && tick - t.threat >= 30) counts.free++
      } else counts[e.cause === 'leave' ? 'unknown' : e.cause]++
    }
    if (!attacks.length) continue
    counts.firstAttack ||= tick
    counts.longestGap = Math.max(counts.longestGap, tick - recent - 1)
    recent = tick
    first ||= attacks.length === 1 ? attacks[0]! : 'tie'
    if (attacks.length > 1) continue
    if (lastSolo && lastSolo !== attacks[0]) counts.leadChanges++
    lastSolo = attacks[0]!
  }
  counts.longestGap = Math.max(counts.longestGap, end.tick - recent)
  assert.equal(counts.turns, 0)
  assert.ok(counts.beforeAction <= counts.beforeAttack && counts.crossed <= counts.dashOverPit)
  assert.equal(counts.out + counts.back + counts.slash + counts.kick + counts.body + counts.walk +
    counts.dash + counts.collapse + counts.unknown, deaths.length)
  const people = [...tracked.values()], winner = end.result!.winner
  function lines(tick: number) {
    const s = states[tick]
    return s && !s.result ? s.players.map(p => p.dead ? '-' : lane(p.pos.y)).join('') : '-'.repeat(people.length)
  }
  return { ticks: end.tick, winner: winner ?? 'draw', reason: end.result!.reason,
    actionsAt: pack(people.map(t => t.action)), actedAny: people.filter(t => t.action).length,
    first, acted: people.filter(t => t.attack).length, attacksAt: pack(people.map(t => t.attack)),
    launchesAt: pack(people.map(t => t.launch)), dashesAt: pack(people.map(t => t.dash)),
    opening: people.map(t => t.opening).join(''), lane1: lines(60), lane2: lines(120), lane3: lines(180),
    gates: gates ? people.map(t => t.gate || '-').join('') : '',
    deaths: pack(deaths),
    comeback: +(!!winner && tracked.get(winner)!.dropped), ...counts }
}
