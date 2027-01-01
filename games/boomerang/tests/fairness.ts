import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'
import { links, modes, seats, cases, runTrial, type Exercise } from './arena-link.ts'

// 不挑選有利的時間點。依「釋出後第幾刻」或「同時按下前後幾刻」完整輸出。
type Row = ReturnType<typeof runTrial>['row']
const values=(exercise:Exercise)=>{
  if (exercise==='move') return [0]
  if (exercise==='trade' || exercise==='slash' || exercise==='kick') return [-2,-1,0,1,2]
  return Array.from({length:exercise==='blade'?21:31},(_,i)=>i)
}
const rows:Row[]=[], movement:object[]=[], timelines:object[]=[]
const to=(name:string)=>new URL('../trials/arena/'+name,import.meta.url)
const csv=(items:object[])=>[Object.keys(items[0]!).join(','),...items.map(row=>Object.values(row).join(','))].join('\n')+'\n'
for (const link of links) {
  for (const mode of modes) for (const attacker of seats) for (const exercise of cases) for (const wait of values(exercise)) {
    const test={mode,attacker,exercise,wait,link}
    const save=mode==='D+' && attacker==='A' && link.rtt===150 && link.kind==='even' &&
      ((exercise==='windup' && wait===10) || (exercise==='slash' && wait===0) || (exercise==='kick' && wait===0))
    const {row,metric,detail,record}=runTrial(test,save)
    rows.push(row)
    if (save) writeFileSync(to('replay-'+exercise+'.json'),JSON.stringify(record)+'\n')
    if (exercise==='move') {
      const label={mode,attacker,rtt:link.rtt,link:link.kind}
      movement.push({...label,...metric})
      for (const frame of detail) timelines.push({...label,...frame})
    }
  }
  console.log(link,rows.length)
}
const groups = links.flatMap(({kind,rtt})=>modes.flatMap(mode=>seats.map(attacker=>{
  const same=rows.filter(r=>r.link===kind && r.rtt===rtt && r.mode===mode && r.attacker===attacker)
  const condition=(exercise:Exercise)=>same.filter(r=>r.exercise===exercise)
  const exact=(exercise:Exercise)=>condition(exercise).find(r=>r.wait===0)!
  const successes=(exercise:Exercise)=>condition(exercise).filter(r=>exercise==='evade' ?
    r.land>=0 && r.victor==='live' : r.parry>=0).map(r=>r.wait)
  const window=(exercise:Exercise)=>successes(exercise).join(' ')
  const wind=condition('windup')
  const first=wind[0]!
  const trades=exact('trade'),slashes=exact('slash'),kicks=exact('kick')
  return {mode,attacker,rtt,link:kind,windup:window('windup'),blade:window('blade'),evade:window('evade'),
    windupSeen:first.windup,bladeSeen:first.blade,
    throwVisible:first.aVisible<0?-1:first.aVisible-first.aPress,
    throwServer:first.aServer-first.aPress,throwAck:first.aConfirm-first.aPress,
    slashVisible:slashes.aVisible<0?-1:slashes.aVisible-slashes.aPress,
    kickVisible:kicks.aVisible<0?-1:kicks.aVisible-kicks.aPress,
    dashVisible:exact('evade').bVisible<0?-1:exact('evade').bVisible-exact('evade').bPress,
    trade:trades.victor,slash:slashes.victor,kick:kicks.victor,push:kicks.push,
    localOnly:same.filter(r=>r.bVisible>=0 && r.bServer<0).length,
    afterEnd:same.filter(r=>r.exercise!=='move' && r.bPress<0).length,
  }
})))
const keys=['aPress','aVisible','aServer','aConfirm','launch','windup','blade','bPress','bVisible','bServer',
  'bConfirm','parry','push','land','end','victor','reason','declined','ticks'] as const
let mirrors=0,matched=0,ties=0
const mirror = new Map<string,Row>()
for (const row of rows) {
  if (row.link!=='even' && row.link!=='stall') continue
  const id=[row.mode,row.rtt,row.link,row.exercise,row.wait].join('/')
  if (row.attacker==='A') mirror.set(id,row)
  else {
    const previous=mirror.get(id)!
    const same=keys.every(k=>previous[k]===row[k])
    mirrors++
    if (same) matched++
    assert.ok(same,'對稱換邊出現差異 '+id)
  }
  if ((row.exercise==='trade'||row.exercise==='slash') && row.wait===0) {
    assert.equal(row.victor,'tie')
    ties++
  }
}
const report = {
  trials:rows.length,ticks:rows.reduce((n,r)=>n+r.ticks,0),mirrors,matched,ties,
  declined:rows.reduce((n,r)=>n+r.declined,0),
  localOnly:groups.reduce((n,r)=>n+r.localOnly,0),
  noInputAfterEnd:groups.reduce((n,r)=>n+r.afterEnd,0),
  emptyWindup:groups.filter(r=>!r.windup.length).length,emptyBlade:groups.filter(r=>!r.blade.length).length,
}
writeFileSync(to('fairness.csv.gz'),gzipSync(csv(rows),{level:9}))
writeFileSync(to('windows.csv'),csv(groups))
writeFileSync(to('motion.csv.gz'),gzipSync(csv(timelines),{level:9}))
writeFileSync(to('stall.csv'),csv(movement))
writeFileSync(to('fairness.json'),JSON.stringify(report,null,2)+'\n')
console.log(report)
