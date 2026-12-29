import assert from 'node:assert/strict'
import type { Row } from './terrain-battles.ts'

type Value = string | number
export function csv<T extends Record<string, Value>>(table: T[]) {
  const fields = Object.keys(table[0]!)
  return [fields.join(','), ...table.map(r => fields.map(k => {
    const value = String(r[k])
    assert.ok(!/[,\n"]/.test(value) && value !== 'undefined')
    return value
  }).join(','))].join('\n') + '\n'
}

const round = (n: number) => +n.toFixed(3)
export function quantile(values: number[], q: number) {
  return values.slice().sort((a,b) => a-b)[Math.ceil(values.length*q)-1]
}
const seconds = (values: number[], q = 0.5) => {
  const t = quantile(values,q)
  return t === undefined ? '' : round(t/60)
}
function split(rows: Row[], parts = true) {
  const ids = [...new Set(rows.map(r => r.id))]
  return ids.flatMap(id => [2,4].flatMap(seats => {
    const sample = rows.filter(r => r.id === id && r.seats === seats)
    if (!sample.length) return []
    const groups = [...new Set(sample.map(r => r.group))]
    const subsets = parts ? ['all','same','mixed', ...groups.map(String)] : ['all','same','mixed']
    return subsets.map(subset => ({id,seats,subset, data: sample.filter(r =>
      subset === 'all' || subset === r.mix || subset === String(r.group))}))
  }))
}

export function distribution(rows: Row[]) {
  return split(rows).map(({id,seats,subset,data}) => {
    const sum = (f: (r: Row) => number) => data.reduce((s,r) => s + f(r),0)
    const n = data.length, ticks = data.map(r => r.ticks)
    const attacks = data.map(r => r.firstAttack).filter(Boolean)
    const fights = data.map(r => r.firstFight).filter(Boolean)
    const unique = data.filter(r => r.first.length === 1)
    const firstTimes = (f: (r: Row) => string) => data.flatMap(r => f(r).split('|').map(Number)).filter(Boolean)
    return { id, seats, subset, seeds: new Set(data.map(r => r.seed)).size, n,
      mean: round(sum(r => r.ticks)/(n*60)), p10: seconds(ticks,0.1), p50: seconds(ticks),
      p95: seconds(ticks,0.95), max: seconds(ticks,1), attacks: attacks.length, attackP50: seconds(attacks),
      fights: fights.length, fightP50: seconds(fights), launchP50: seconds(firstTimes(r => r.launchesAt)),
      actionP50: seconds(firstTimes(r => r.actionsAt)), beforeAction: sum(r => r.beforeAction),
      allAny: sum(r => +(r.actedAny === seats)), pressed: Math.max(...data.map(r => r.pressed)),
      slowStart: sum(r => +(!r.firstAttack || r.firstAttack > 120)),
      earlyFight: sum(r => +(r.firstFight > 0 && r.firstFight <= 120)),
      dashP50: seconds(firstTimes(r => r.dashesAt)), beforeAttack: sum(r => r.beforeAttack), early: sum(r => r.early),
      allActed: sum(r => +(r.acted === seats)), solo: unique.length,
      soloWins: unique.filter(r => r.winner === r.first).length,
      switched: sum(r => +(r.leadChanges > 0)), leadChanges: sum(r => r.leadChanges),
      comeback: sum(r => r.comeback), defended: sum(r => +(r.parries + r.pushes > 0)),
      quiet: sum(r => +(r.longestGap >= 300)), time: sum(r => +(r.reason === 'time')),
      double: sum(r => +(r.reason === 'double')), throws: sum(r => r.throws), launches: sum(r => r.launches),
      turnChances: sum(r => r.turnChances), turns: sum(r => r.turns), parries: sum(r => r.parries),
      ripostes: sum(r => r.ripostes), slashes: sum(r => r.slashes), kicks: sum(r => r.kicks), pushes: sum(r => r.pushes),
      dashes: sum(r => r.dashes), fixes: sum(r => r.fixes), walls: sum(r => r.walls),
      catches: sum(r => r.catches), pickups: sum(r => r.pickups), shores: sum(r => r.shores),
      recallStarts: sum(r => r.recallStarts), recalls: sum(r => r.recalls), interrupts: sum(r => r.interrupts),
      out: sum(r => r.out), back: sum(r => r.back), slash: sum(r => r.slash), kick: sum(r => r.kick),
      body: sum(r => r.body), walk: sum(r => r.walk), dash: sum(r => r.dash), free: sum(r => r.free),
      collapse: sum(r => r.collapse), unknown: sum(r => r.unknown), melee: sum(r => r.melee),
      inRange3: sum(r => r.inRange3), blocked3: sum(r => r.blocked3),
      inRange: sum(r => r.inRange), blocked: sum(r => r.blocked),
      upper: sum(r => r.upper), middle: sum(r => r.middle), lower: sum(r => r.lower),
      inner: sum(r => r.inner), outer: sum(r => r.outer),
      firstIn: sum(r => r.gates.split('I').length-1), firstOut: sum(r => r.gates.split('O').length-1),
      acrossWater: sum(r => r.acrossWater), dashOverPit: sum(r => r.dashOverPit), crossed: sum(r => r.crossed),
      shotOverPit: sum(r => r.shotOverPit),
      held: sum(r => r.held), heldSwap: sum(r => r.heldSwap), lost: sum(r => r.lost), lostSwap: sum(r => r.lostSwap),
      away: sum(r => r.away), awaySwap: sum(r => r.awaySwap),
      aWins: sum(r => +(r.winner === 'A')), bWins: sum(r => +(r.winner === 'B')),
      cWins: sum(r => +(r.winner === 'C')), dWins: sum(r => +(r.winner === 'D')),
    }
  })
}

export function paired(rows: Row[]) {
  const subsets = split(rows,false)
  return subsets.filter(s => s.id !== 'harbor-1').map(({id,seats,subset,data}) => {
    const base = subsets.find(s => s.id === 'harbor-1' && s.seats === seats && s.subset === subset)!.data
    assert.equal(base.length,data.length)
    const seeds = new Map<number,number>()
    const gaps: number[] = [], launch: number[] = [], dash: number[] = []
    const lines = { lane1:0, lane2:0, lane3:0 }, diff = { ...lines }
    let changed = 0, allGain = 0, allLoss = 0
    const defended = (r: Row) => +(r.parries + r.pushes > 0)
    for (const [i,r] of data.entries()) {
      const b = base[i]!
      assert.deepEqual([r.seed,r.rotation,r.modes,r.strategies], [b.seed,b.rotation,b.modes,b.strategies])
      const delta = defended(r) - defended(b)
      seeds.set(r.seed,(seeds.get(r.seed) ?? 0) + delta)
      if (r.acted === seats && b.acted < seats) allGain++
      if (r.acted < seats && b.acted === seats) allLoss++
      if (r.firstFight && b.firstFight) gaps.push(r.firstFight - b.firstFight)
      for (let j = 0; j < seats; j++) {
        changed += +(r.opening[j] !== b.opening[j])
        for (const key of ['lane1','lane2','lane3'] as const) {
          if (r[key][j] === '-' || b[key][j] === '-') continue
          lines[key]++
          diff[key] += +(r[key][j] !== b[key][j])
        }
        for (const key of ['launchesAt','dashesAt'] as const) {
          const a = +r[key].split('|')[j]!, c = +b[key].split('|')[j]!
          if (a && c) (key === 'launchesAt' ? launch : dash).push(a-c)
        }
      }
    }
    const delta = (f: (r: Row) => number) => data.reduce((s,r,i) => s+f(r)-f(base[i]!),0)
    const net = [...seeds.values()]
    return { id, seats, subset, seeds: seeds.size, n:data.length,
      seconds: round(delta(r => r.ticks)/(60*data.length)), fights: gaps.length, fightP50: seconds(gaps),
      bothLaunch: launch.length, launchP50: seconds(launch), bothDash: dash.length, dashP50: seconds(dash),
      launchEarlier: launch.filter(t => t <= -6).length, launchLater: launch.filter(t => t >= 6).length,
      dashEarlier: dash.filter(t => t <= -6).length, dashLater: dash.filter(t => t >= 6).length,
      both1: lines.lane1, diff1: diff.lane1, both2: lines.lane2, diff2: diff.lane2, both3: lines.lane3, diff3: diff.lane3,
      openingChanged: changed, allGain, allLoss, defended: delta(defended),
      up: net.filter(n => n > 0).length, same: net.filter(n => n === 0).length, down: net.filter(n => n < 0).length,
      kick: delta(r => r.kick), free: delta(r => r.free), early: delta(r => r.early), beforeAttack: delta(r => r.beforeAttack) }
  })
}
