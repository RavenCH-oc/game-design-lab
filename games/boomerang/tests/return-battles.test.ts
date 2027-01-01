import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { settings } from '../core/config.ts'
import { createTerrain, player, replay } from '../core/engine.ts'
import { dist, dot, preview } from '../core/geometry.ts'
import { skyRegion } from '../core/sky.ts'
import type { Event, Impact, State } from '../core/types.ts'
import { expand } from '../record.ts'
import { exposures } from './return-battles-observe.ts'
import { checkPrefix, lineups, maps, match, type Hit, type Row, type Rule, type Suite } from './return-battles-run.ts'
import { firstHits } from './return-battles-table.ts'
import type { roster } from './maps-roster.ts'

const read = (path:string) => readFileSync(new URL('../trials/return/battles/'+path,import.meta.url),'utf8')

it('不同階段的遊戲和策略種子不重疊，換邊與輪席完整保留每人的亂數',()=>{
  const games = new Set<number>(), bots = new Set<number>(), permutations = new Set<string>()
  for (const suite of ['pilot','explore','hold'] as Suite[]) for (const seats of [2,4] as const) {
    if (suite==='pilot' && seats===2) continue
    let last:ReturnType<typeof roster> = []
    for (const { seed,rotation,setup,group } of lineups(suite,seats)) {
      if (!rotation) {
        expect(games.has(seed)).toBe(false)
        games.add(seed)
        for (const p of setup) {
          expect(bots.has(p.strategy)).toBe(false)
          bots.add(p.strategy)
        }
        last = setup
      }
      expect(setup).toEqual([...last.slice(rotation),...last.slice(0,rotation)])
      if (suite==='hold' && group===5) permutations.add(setup.map(p=>p.mode).join('/'))
    }
  }
  expect(permutations.size).toBe(24)
})

it('雙橋同一首擊，原版空手到被斬，B 在第三人出手前接回',()=>{
  const lineup = [...lineups('pilot',4)][1]!
  const a = match('bridges-1','drop',lineup), b = match('bridges-1','return',lineup)
  checkPrefix(a,b)
  const first = { owner:'C',launch:84,hit:128,phase:'out',targets:'D',risk:1,first:1 }
  expect(a.hit[0]).toMatchObject({ ...first,outcome:'third',death:'slash',lag:68 })
  expect(b.hit[0]).toMatchObject({ ...first,outcome:'rearmed',recovery:'catch',lag:30 })
  expect(firstHits([a.row,b.row],[...a.hit,...b.hit])[0]).toMatchObject({
    n:1,drop30:0,return30:1,onlyDropThird:1,both:0,lagDeltaP50:'',
  })
})

it('開發期浮空島對望反例只讀錄下的動作，保留連續 2329 刻沒有攻擊的舊路徑',()=>{
  const record = expand(JSON.parse(read('sky-stall.json')))
  const { state,events } = replay(record)
  expect(state.tick).toBe(2443)
  expect(state.result).toEqual(record.result)
  const attacks = events.flatMap((batch,i)=>batch.some(e=>e.type==='action' &&
    ['throw','slash','kick'].includes(e.kind)) ? [i+1] : [])
  expect(attacks.slice(-2)).toEqual([96,2426])
})

// 只測計數器的事件表，不列入對戰樣本。特別覆蓋死亡後重設 held 與同刻取回。
function count(outcome:'pickup'|'tie'|'body'|'mutual'|'chain') {
  const hit:Impact = { type:'impact',id:'A',phase:'out',targets:['B','C'] }
  const back:Impact = { type:'impact',id:'A',phase:'back',targets:['D'] }
  const states:State[] = [], events:Event[][] = [[],[],[]], impacts:Impact[][] = [[],[hit],[]]
  for(let tick=0;tick<=3;tick++) {
    const s = createTerrain(1,'bridges-1',4,outcome==='pickup'?'drop':'return')
    s.tick = tick
    if (tick===1) player(s,'A').blade.phase = 'out'
    if (tick>=2) {
      for (const id of hit.targets) player(s,id).dead='out'
      if (outcome==='mutual') player(s,'A').dead='kick'
      else if (outcome!=='pickup') player(s,'A').blade.phase='back'
    }
    states.push(s)
  }
  events[0]!.push({ type:'launch',id:'A' })
  for (const id of hit.targets) events[1]!.push({type:'death',id,cause:'out'})
  if (outcome==='pickup') events[1]!.push({type:'pickup',id:'A'})
  if (outcome==='mutual') events[1]!.push({type:'death',id:'A',cause:'kick'})
  if (outcome==='tie' || outcome==='body') {
    const a = player(states[3]!,'A')
    a.dead = outcome==='tie'?'out':'fall'
    a.blade.phase='held'
    if (outcome==='tie') events[2]!.push({type:'catch',id:'A'})
    events[2]!.push({type:'death',id:'A',cause:a.dead})
  }
  if (outcome==='chain') {
    impacts[2]!.push(back)
    events[2]!.push({type:'death',id:'D',cause:'back'})
    states[3]!.result={winner:'A',reason:'back',deaths:[{id:'D',cause:'back'}]}
  }
  return exposures({ states,events,impacts,frames:[] })
}

it('並列多人只開一次觀察窗，首擊後同鏢再命中另計連殺',()=>{
  const hits = count('chain')
  expect(hits).toHaveLength(1)
  expect(hits[0]).toMatchObject({ targets:'BC',risk:1,second:3,others:'D',outcome:'end',lag:1 })
})

it('取回同刻死亡、互推與同歸於盡都不歸為第三人提前擊殺',()=>{
  expect(count('pickup')[0]).toMatchObject({ outcome:'rearmed',lag:0,risk:1 })
  expect(count('tie')[0]).toMatchObject({ outcome:'tie',recovery:'catch',lag:1 })
  expect(count('body')[0]).toMatchObject({ outcome:'other',recovery:'',lag:1 })
  expect(count('mutual')[0]).toMatchObject({ outcome:'mutual',lag:0,risk:0 })
})

function table<T>(name:string) {
  const [head,...data] = read('hold/'+name+'.csv').trim().split(/\r?\n/)
  const keys = head!.split(',')
  return data.map(line=>{
    const values = line.split(',')
    if (values.length!==keys.length) throw Error(name+' 表格欄數錯誤')
    return Object.fromEntries(keys.map((k,i)=>[k,values[i]])) as Record<keyof T,string>
  })
}
const games = table<Row>('rows'), hits = table<Hit>('hits')
const crossings = games.filter(r=>r.id==='sky-1' && (+r.ready || +r.missed))
const { samples } = JSON.parse(read('hold/settings.json')) as {samples:Record<string,string>}

it('保留組覆蓋指定的同種子、跨圖、跨規則雙人換邊與四人輪席',()=>{
  for (const id of maps) for (const rule of ['S2','drop','return']) {
    const records = games.filter(r=>r.id===id && r.rule===rule)
    const setup = id==='bridges-1' && rule==='S2' ? [] : [...lineups('hold',rule==='S2'?2:4)]
    expect(records.map(r=>[+r.seed,+r.rotation,r.modes,r.strategies])).toEqual(
      setup.map(s=>[s.seed,s.rotation,s.setup.map(p=>p.mode).join('|'),s.setup.map(p=>p.strategy).join('|')]))
  }
  expect(games).toHaveLength(912)
  expect(crossings).toHaveLength(10)
})

it('共同首擊窗都能配回同一席、同一把投擲和同一批目標，死亡不計成取回',()=>{
  const first = (rule:string) => hits.filter(h=>h.rule===rule && +h.first && +h.risk)
    .map(h=>[h.id,h.seed,h.rotation,h.owner,h.launch,h.hit,h.phase,h.targets])
  expect(first('drop')).toEqual(first('return'))
  expect(first('drop').length).toBeGreaterThan(0)
  expect(hits.every(h=>!+h.second || (h.rule==='return' && h.phase==='out' && +h.second>+h.hit))).toBe(true)
  for (const h of hits) {
    if (h.outcome==='rearmed') expect(h.recovery && !h.death).toBe(true)
    if (h.outcome==='third') expect(+h.lag>0 && +h.risk===1 && !!h.death && !h.recovery).toBe(true)
  }
})

it.each([...new Set(Object.values(samples))])('代表回放 %s 的終局、關鍵刻和模式符合逐局表',path=>{
  const r = expand(JSON.parse(read('hold/'+path)))
  const { state,events } = replay(r)
  const game = games.find(g=>'replays/'+[g.id,g.rule,g.seed,g.rotation].join('-')+'.json'===path)!
  expect(state.version).toBe(game.version)
  expect(state.mapId).toBe(game.id)
  expect(state.seed).toBe(+game.seed)
  expect(state.tick).toBe(+game.ticks)
  expect(state.result).toEqual(r.result)
  expect(state.hitRule ?? state.series ?? 'drop').toBe(game.rule)
  const deaths = events.flatMap((batch,i)=>batch.flatMap(e=>e.type==='death' ?
    [[i+1,e.id,e.fallKind ?? e.cause].join(':')] : []))
  expect(deaths.join('|')).toBe(game.deaths)
})

// 事後逐一回看已列入保留表的登島待機與衝刺失足，不加入新局或改動選例條件。
it.each(crossings)('浮空島 $seed 輪 $rotation $rule 的待機、出招與深淵相撞',r=>{
  const setup = [...lineups('hold',+r.seats as 2|4)].find(p=>p.seed===+r.seed && p.rotation===+r.rotation)!
  const { row,log:{ states,frames,events } } = match('sky-1',r.rule as Rule,setup)
  expect(row).toMatchObject({ deaths:r.deaths, ticks:+r.ticks, winner:r.winner, ready:+r.ready,
    islandWait:+r.islandWait, off:0, missed:+r.missed })
  if (row.ready) {
    const [id,land,ready,actions] = row.seed===829400403 ? ['B',367,506,['509 dash']] as const :
      row.seed===829400503 ? ['D',76,215,['218 dash']] as const :
      row.rotation===2 ? ['B',64,203,['206 kick','251 dash']] as const :
      ['A',64,203,['206 kick','260 kick']] as const
    expect(events[land-1]!.some(e=>e.type==='land' && e.id===id)).toBe(true)
    expect(skyRegion(player(states[land]!,id).pos)).toBe('center')
    expect(player(states[ready-1]!,id).cooldown).toBe(1)
    const turn = events.slice(ready-1,ready-1+row.islandWait)
    expect(turn.flatMap((batch,i)=>batch.flatMap(e=>e.type==='action' && e.id===id ?
      [`${ready+i} ${e.kind}`] : []))).toEqual(actions)
  }
  if (!row.missed) return
  const duel = row.seats===2, contact = duel ? 122 : 258
  const s = states[contact]!, a = player(s,'A'), b = player(s,'B')
  expect(dot(a.dash!.dir,b.dash!.dir)).toBeLessThan(-0.98)
  expect(dist(a.pos,b.pos)).toBeCloseTo(2*settings.radius,7)
  for (const p of [a,b]) {
    const i = (duel ? 116 : p.id==='A' ? 256 : 251)-1
    const from = player(states[i]!,p.id).pos
    const command = frames[i]![p.id]!.action!
    expect(command.kind).toBe('dash')
    const landing = preview(from,command.dir,i,'sky-1')
    expect(landing.how).toBe('safe')
    expect(skyRegion(landing.pos)).not.toBe(skyRegion(from))
    expect(skyRegion(p.pos)).toBeUndefined()
    expect(states[contact-1]!.paths[p.id]!.length).toBeGreaterThan(1)
    expect(s.paths[p.id]).toHaveLength(1)
  }
  expect(events.at(-1)!.flatMap(e=>e.type==='land' && e.how==='fall' ? [e.id] : []))
    .toEqual(duel ? ['A','B'] : ['B'])
})
