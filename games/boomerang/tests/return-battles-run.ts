import assert from 'node:assert/strict'
import { createTerrain, recordReplay, replay, step } from '../core/engine.ts'
import { isNewTerrainId, terrainVersion, terrainVersion2, type HitRule } from '../core/terrain.ts'
import type { Bot, Frame, Impact, State } from '../core/types.ts'
import { createBot, type Mode } from '../bot.ts'
import { expand } from '../record.ts'
import { mixed, roster, simulate } from './maps-roster.ts'
import { observe, type Log } from './return-battles-observe.ts'

export const plans = {
  pilot:   { base:711300000, strategy:0xb812fd51, counts:[1,1,1] },
  explore: { base:732500000, strategy:0x58f3cbe2, counts:[2,2,2] },
  hold:    { base:829400000, strategy:0xde37102b, counts:[9,9,6] },
}
export type Suite = keyof typeof plans
export const maps = ['bridges-1','altar-1','altar-3','sky-1'] as const
export type Field = typeof maps[number]
export type Rule = 'S2' | HitRule

type Setup = { group:number, seed:number, rotation:number, seats:2|4, setup:ReturnType<typeof roster> }
export function* lineups(suite: Suite, seats: 2|4): Generator<Setup> {
  const plan = plans[suite]
  for (const [k,count] of plan.counts.entries()) for (let n=0;n<count;n++) {
    const group = k+(seats===2 ? 0 : 3)
    const modes: Mode[] = k===2 ? (seats===2 ? ['normal','master'] : mixed(n)) :
      Array<Mode>(seats).fill(k===0 ? 'normal' : 'master')
    const series = group*100+n
    const seed = plan.base+series
    for (let rotation=0;rotation<seats;rotation++) {
      const setup = roster(plan.strategy,modes,series,rotation)
      yield { group, seed, rotation, seats, setup }
    }
  }
}

const json = (value: unknown) => JSON.stringify(value)

// 合法性直接沿用原試局。離線命中收集器在動作封存後才連至重播，AI 不會讀到它。
export function match(id: Field, rule: Rule, lineup: Setup, factory:(seed:number,mode:Mode)=>Bot=createBot) {
  const { group,seed,rotation,seats,setup } = lineup
  const initial = createTerrain(seed,id,seats,rule==='S2' ? undefined : rule)
  assert.equal(initial.version,isNewTerrainId(id) || rule==='return' ? terrainVersion2 : terrainVersion)
  assert.equal(initial.series,seats===2 ? 'S2' : undefined)
  assert.equal(initial.trial?.radius,seats===2 ? 0.58 : undefined)
  assert.equal(initial.hitRule,initial.version===terrainVersion2 && seats===4 ? rule : undefined)
  const states: State[] = []
  const run = simulate(initial,setup,s=>states.push(s),factory)
  states.push(run.state)
  const full = recordReplay(run.state,run.frames)
  const { frames,...header } = full
  const changes: [number,Frame][] = []
  let prev = ''
  for (const [i,f] of frames.entries()) {
    const data = json(f)
    if (data!==prev) changes.push([i,f])
    prev = data
  }
  const packed = { ...header, ticks:run.state.tick, result:run.result, changes }
  const impacts: Impact[][] = []
  for (const form of [full,packed]) {
    const record = expand(JSON.parse(json(form)))
    assert.ok(record.version===terrainVersion || record.version===terrainVersion2)
    const restored = replay(record)
    assert.equal(json(restored.state),json(run.state))
    assert.equal(json(restored.events),json(run.history))
    assert.equal(record.frames.length,frames.length)
    let current = createTerrain(record.seed,record.mapId,record.seats,record.hitRule)
    assert.equal(json(current),json(initial))
    for (const [i,f] of record.frames.entries()) {
      const shots: Impact[] = []
      const next = step(current,f,[],undefined,shots)
      assert.equal(json(next.state),json(states[i+1]))
      assert.equal(json(next.frame),json(frames[i]))
      assert.equal(json(next.events),json(run.history[i]))
      if (form===full) impacts.push(shots)
      else assert.equal(json(shots),json(impacts[i]))
      const sent = next.events.filter(e=>e.type==='impact')
      if (rule==='return') assert.equal(json(sent),json(shots))
      else assert.equal(sent.length,0)
      current = next.state
    }
  }
  const log: Log = { states,frames,events:run.history,impacts }
  const { row,hit } = observe(log)
  const key = { id,rule,group,seed,rotation }
  return {
    log, packed,
    row:{ ...key, seats, version:initial.version, modes:setup.map(p=>p.mode).join('|'),
      strategies:setup.map(p=>p.strategy).join('|'), ...row },
    hit:hit.map(h=>({ ...key,...h })),
  }
}

export type Match = ReturnType<typeof match>
export type Row = Match['row']
export type Hit = Match['hit'][number]

// 首個觸發刻可有數把鏢，同刻全收。未觸發時必須整局等價。
export function checkPrefix(a: Match, b: Match) {
  assert.equal(a.row.rule,'drop')
  assert.equal(b.row.rule,'return')
  for (const key of ['id','group','seed','rotation','modes','strategies'] as const) {
    assert.equal(a.row[key],b.row[key])
  }
  const t = a.hit[0]?.hit
  assert.equal(t,b.hit[0]?.hit)
  const identity = (m: Match) => m.hit.filter(h=>h.first).map(h=>[h.owner,h.launch,h.phase,h.targets,h.risk])
  assert.deepEqual(identity(a),identity(b))
  const ticks = t ?? a.row.ticks
  if (!t) assert.equal(a.row.ticks,b.row.ticks)
  for (let i=0;i<=ticks;i++) {
    if (i>0) assert.equal(json(a.log.frames[i-1]),json(b.log.frames[i-1]))
    if (i===t) break
    if (i>0) assert.equal(json(a.log.events[i-1]),json(b.log.events[i-1]))
    const { version:av,hitRule:ar,...x } = a.log.states[i]!
    const { version:bv,hitRule:br,...y } = b.log.states[i]!
    assert.equal(json(x),json(y))
  }
}
