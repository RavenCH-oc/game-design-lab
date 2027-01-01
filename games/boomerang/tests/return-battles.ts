import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { profiles } from '../ai/profiles.ts'
import { createBot, type Mode } from '../bot.ts'
import { getTerrain } from '../core/maps.ts'
import { snapshot } from '../core/engine.ts'
import type { Bot } from '../core/types.ts'
import { csv, quantile } from './terrain-battles-table.ts'
import { checkPrefix, lineups, maps, match, plans, type Field, type Hit, type Match, type Row, type Rule, type Suite } from './return-battles-run.ts'
import { firstHits, pairs, summary } from './return-battles-table.ts'

const suite = process.argv[2] as Suite
if (!Object.hasOwn(plans,suite)) throw Error('請選 pilot、explore 或 hold')
const [mode,...args] = process.argv.slice(3)
const root = new URL('../trials/return/battles/'+suite+'/',import.meta.url)
const stages = (suite==='pilot' ? maps.slice(0,1) : maps)
const plan = plans[suite]

function trace() {
  const [map,rule,seed,rotation] = args
  const id = map as Field
  assert.ok(args.length===4 && stages.includes(id) &&
    (rule==='drop' || rule==='return' || (rule==='S2' && id!=='bridges-1')))
  const group = [...lineups(suite,rule==='S2'?2:4)].find(r=>r.seed===Number(seed) && r.rotation===Number(rotation))
  assert.ok(group,'請指定逐局表內的地圖、規則、種子與輪席')
  const { log } = match(id,rule,group)
  for (const [i,state] of log.states.entries()) {
    console.log(JSON.stringify({ view:snapshot(state),events:log.events[i-1] ?? [], impacts:log.impacts[i-1] ?? [] }))
  }
}

// 依預先指定的地圖、組別、種子與輪席順序取第一例。原版較快一例保留兩側操作。
function select(a: Match, b: Match, save: (tag:string,run:Match)=>void) {
  const first = a.hit.filter(h=>h.first && h.risk), other = b.hit.filter(h=>h.first && h.risk)
  if (a.row.id==='bridges-1' && first.length) { save('firstDrop',a); save('firstReturn',b) }
  const faster = first.some((h,i)=>h.outcome==='rearmed' && other[i]!.outcome==='rearmed' && h.lag<other[i]!.lag)
  if (faster) { save('fasterDrop',a); save('slowerReturn',b) }
  if (b.row.chain) save('chain',b)
  if (b.hit.some(h=>h.blocked==='parry')) save('parry',b)
  if (b.hit.some(h=>h.blocked==='wall')) save('wall',b)
}

function run() {
  const check = mode==='--check', write = mode==='--write'
  if (args.length || (mode && !check && !write)) throw Error('請選 --check、--write 或 --trace <map> <rule> <seed> <rotation>')
  const began = performance.now()
  const times = new Map<Mode,number[]>()
  function timedBot(seed:number,level:Mode): Bot {
    const bot = createBot(seed,level)
    if (!times.has(level)) times.set(level,[])
    const samples = times.get(level)!
    return sight=>{
      const t = performance.now()
      const action = bot(sight)
      samples.push(performance.now()-t)
      return action
    }
  }
  const rows: Row[] = [], hits: Hit[] = [], data = new Map<string,string>()
  const samples: Record<string,string> = {}
  function save(tag:string,m:Match) {
    if (suite!=='hold' || samples[tag]) return
    const { id,rule,seed,rotation } = m.row
    const path = 'replays/'+[id,rule,seed,rotation].join('-')+'.json'
    samples[tag] = path
    data.set(path,JSON.stringify(m.packed)+'\n')
  }
  for (const id of stages) {
    for (const seats of [2,4] as const) {
      if (id==='bridges-1' && seats===2) continue
      for (const lineup of lineups(suite,seats)) {
        const play = (rule:Rule) => {
          const m = match(id,rule,lineup,timedBot)
          const r = m.row
          rows.push(r)
          hits.push(...m.hit)
          if (r.third) save('third',m)
          if (id==='altar-3' && r.crossed) save('crossed',m)
          if (r.direct) save('direct',m)
          if (r.on) save('island',m)
          if (r.via) save('via',m)
          if (r.walk || r.dash) save('fall',m)
          if (r.longestGap>=300) save('quiet',m)
          if (r.reason==='time') save('timeout',m)
          return m
        }
        if (seats===2) play('S2')
        else {
          const a = play('drop'), b = play('return')
          checkPrefix(a,b)
          select(a,b,save)
        }
      }
    }
    console.log(id,'完成，累計',rows.length,'局',((performance.now()-began)/1000).toFixed(2),'秒')
  }
  const n = plan.counts.reduce((s,v)=>s+v,0)
  assert.equal(rows.length,n*(suite==='pilot'?8:38))
  const counts = { games:rows.length, ticks:rows.reduce((s,r)=>s+r.ticks,0) }
  const tables = summary(rows,hits), first = firstHits(rows,hits)
  const settings = { suite,plan,...counts, illegal:0,mismatches:0, profiles, samples, terrain:stages.map(id=>{
    const { hint,...map } = getTerrain(id)
    return map
  }) }
  data.set('settings.json',JSON.stringify(settings,null,2)+'\n')
  data.set('rows.csv',csv(rows))
  data.set('hits.csv',csv(hits))
  data.set('summary.csv',csv(tables))
  data.set('paired.csv',csv(pairs(rows)))
  data.set('first.csv',csv(first))
  const cost = { ...counts, seconds:+((performance.now()-began)/1000).toFixed(3),
    node:process.version, peakMiB:+(process.resourceUsage().maxRSS/1024).toFixed(2),
    ai:[...times].map(([level,v])=>({ level,calls:v.length,p95ms:+quantile(v,0.95)!.toFixed(5) })) }
  if (write) {
    mkdirSync(new URL(suite==='hold'?'replays/':'./',root),{recursive:true})
    data.set('cost.json',JSON.stringify(cost,null,2)+'\n')
  }
  for (const [name,content] of data) {
    const file = new URL(name,root)
    if (write) writeFileSync(file,content)
    if (check) assert.ok(readFileSync(file,'utf8').replaceAll('\r\n','\n')===content,name+' 與重跑結果不同')
  }
  console.log(cost)
  console.table(tables.filter(r=>r.group==='all').map(({ id,rule,n,p50,launches,risk,third,chain,early,quiet,time,direct,on,off,via })=>
    ({ id,rule,n,p50,launches,risk,third,chain,early,quiet,time,direct,on,off,via })))
  console.table(first.filter(r=>r.group==='all'))
  if (check) console.log(suite,'逐局、首擊、配對、版本及代表回放一致')
}
if (mode==='--trace') trace()
else run()
