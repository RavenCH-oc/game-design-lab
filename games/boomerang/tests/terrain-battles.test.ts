import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { replay } from '../core/engine.ts'
import { getTerrain, type FieldId } from '../core/maps.ts'
import { isTerrainId, terrainIds, terrainVersion } from '../core/terrain.ts'
import { expand } from '../record.ts'
import type { Row } from './terrain-battles.ts'

const read = (name: string) => readFileSync(new URL('../trials/terrain/battles/' + name,import.meta.url),'utf8')
const { samples } = JSON.parse(read('hold/settings.json')) as { samples: Record<string,string> }
function batch(name: string) {
  const [header,...lines] = read(name+'/rows.csv').trim().split(/\r?\n/)
  const columns = header!.split(',')
  return lines.map(line => {
    const values = line.split(',')
    if (values.length !== columns.length) throw Error(name+' 逐局資料欄位不全')
    return Object.fromEntries(columns.map((k,i) => [k,values[i]])) as Record<keyof Row,string>
  })
}
const rows = batch('hold')

it('保留組與探索種子隔離，逐圖逐席比對配對、輪席和策略種子', () => {
  const previous = [...batch('pilot'),...batch('explore')]
  const games = new Set(previous.map(r => r.seed))
  const bots = new Set(previous.flatMap(r => r.strategies.split('|')))
  expect(rows.some(r => games.has(r.seed) || r.strategies.split('|').some(s => bots.has(s)))).toBe(false)
  const lineup = (id:FieldId, count:number) => rows.filter(r => r.id === id && +r.seats === count)
    .map(({ seed,rotation,modes,strategies }) => ({ seed,rotation,modes,strategies }))
  for (const count of [2,4] as const) {
    const base = lineup('harbor-1',count)
    const seeds = [...new Set(base.map(r => r.seed))]
    expect(seeds.length).toBe(count === 2 ? 60 : 18)
    expect(base.length).toBe(seeds.length*count)
    for (const seed of seeds) {
      expect(+seed).toBeGreaterThanOrEqual(493600000)
      const group = base.filter(r => r.seed === seed)
      for (let k = 0; k < count; k++) {
        expect(+group[k]!.rotation).toBe(k)
        for (const key of ['modes','strategies'] as const) {
          const list = group[0]![key].split('|')
          expect(group[k]![key]).toBe(list.slice(k).concat(list.slice(0,k)).join('|'))
        }
      }
    }
    for (const id of ['grove-1','aurora-1',...terrainIds] as const) {
      expect(lineup(id,count)).toEqual(isTerrainId(id) && !getTerrain(id).seats.includes(count) ? [] : base)
    }
  }
  expect(rows.every(r => +r.turns === 0 && (+r.seats !== 4 || +r.turnChances === 0))).toBe(true)
})

it('每張熱力圖的事件總數等於格擋、踢中與武器淘汰，取樣不重複計踢落', () => {
  const heat = JSON.parse(read('hold/heat.json')) as { id:FieldId, seats:number, matches:number, cells:[string,number][] }[]
  expect(heat.reduce((n,p) => n+p.matches,0)).toBe(rows.length)
  for (const panel of heat) {
    const sample = rows.filter(r => r.id === panel.id && +r.seats === panel.seats)
    expect(sample.length).toBe(panel.matches)
    expect(panel.cells.reduce((n,[,count]) => n+count,0)).toBe(
      sample.reduce((n,r) => n+Number(r.parries)+Number(r.pushes)+Number(r.slash)+Number(r.out)+Number(r.back),0))
  }
})

it('按既定順序保存新場地首局和反例，沒有出現的事件不虛構樣本', () => {
  const first: Record<string,string> = {}
  for (const r of rows) if (isTerrainId(r.id)) {
    const tags = [r.id+'-'+r.seats]
    if (+r.kick) tags.push('kick')
    if (+r.body) tags.push('body')
    if (+r.back) tags.push('return')
    if (+r.comeback) tags.push('comeback')
    if (+r.beforeAttack) tags.push('early')
    if (+r.free) tags.push('free')
    if (+r.walk + +r.dash > +r.free) tags.push('fall')
    if (+r.longestGap >= 300) tags.push('quiet')
    if (r.reason === 'time') tags.push('timeout')
    if (r.reason === 'double') tags.push(+r.seats === 4 ? 'wipe' : 'double')
    if (+r.dashOverPit) tags.push('over')
    if (+r.crossed) tags.push('cross')
    if (+r.outer) tags.push('outside')
    if (r.id === 'outpost-1' && +r.group === 6 && +r.ticks <= 120 && +r.slash === r.deaths.split('|').length) tags.push('rush')
    for (const tag of tags) first[tag] ??= 'replays/'+r.id+'-'+r.seed+'-'+r.rotation+'.json'
  }
  expect(samples).toEqual(first)
})

it.each([...new Set(Object.values(samples))])('以核心重播 %s，比對動作起點、死因、事件刻及終局', name => {
  const record = expand(JSON.parse(read('hold/'+name)))
  expect(record.version).toBe(terrainVersion)
  const { state, events } = replay(record)
  const reference = rows.find(r => name === 'replays/'+r.id+'-'+r.seed+'-'+r.rotation+'.json')!
  expect(state.mapId).toBe(reference.id)
  expect(state.seed).toBe(+reference.seed)
  expect(state.tick).toBe(+reference.ticks)
  expect(state.result).toEqual(record.result)
  expect(state.result?.winner ?? 'draw').toBe(reference.winner)
  const deaths: string[] = [], first = new Map<string,number>()
  for (const [i,batch] of events.entries()) for (const e of batch) {
    if (e.type === 'death') deaths.push([i+1,e.id,e.cause,e.fallKind].filter(Boolean).join(':'))
    if (e.type === 'action' && !first.has(e.id)) first.set(e.id,i+1)
  }
  expect(deaths.join('|')).toBe(reference.deaths)
  expect(state.players.map(p => first.get(p.id) ?? 0).join('|')).toBe(reference.actionsAt)
})
