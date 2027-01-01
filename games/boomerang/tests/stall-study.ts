import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { runTrial, type Trial } from './arena-link.ts'

type Measurement={
  rtt:number,duration:number,from:number,motion:string,held:number,
  regular:number,candidate:number,b:number,peak:number,candidatePeak:number,bPeak:number,
  residual:number,candidateResidual:number,
}
const logs:Measurement[]=[]
const times=[0,9,15,27]
for (const rtt of [0,60,100,150,200]) for (const duration of times) {
  const count=duration?15:1
  for (let from=20;from<20+count;from++) for (const motion of ['turn','stop','run'] as const) {
    const trial:Trial={mode:'D+',attacker:'A',exercise:'move',wait:0,link:{kind:'stall',rtt,duration,from},motion}
    const regular=runTrial(trial,true), hold=runTrial({...trial,hold:true},true)
    const b=runTrial({...trial,mode:'B'},true)
    assert.deepEqual(hold.record,regular.record)
    assert.deepEqual(hold.row,regular.row)
    if (!duration) assert.deepEqual(hold,regular)
    logs.push({
      rtt,duration,from,motion,held:hold.held,
      regular:regular.metric.maxJump,candidate:hold.metric.maxJump,b:b.metric.maxJump,
      peak:regular.metric.peak,candidatePeak:hold.metric.peak,bPeak:b.metric.peak,
      residual:regular.residual,candidateResidual:hold.residual,
    })
  }
}
const maximum=(ns:number[])=>Math.max(...ns)
const results=times.flatMap(duration=>[0,60,100,150,200].map(rtt=>{
  const rows=logs.filter(r=>r.rtt===rtt && r.duration===duration)
  const peakDelta=maximum(rows.map(r=>r.candidatePeak-r.peak))
  const regular=maximum(rows.map(r=>r.regular)), hold=maximum(rows.map(r=>r.candidate))
  const maxAdditional=maximum(rows.map(r=>r.candidate-r.regular))
  return {duration,rtt,count:rows.length,regular,hold,b:maximum(rows.map(r=>r.b)),peakDelta,
    maxAdditional, improved:rows.filter(r=>r.candidate<r.regular-1e-6).length,
    worse:rows.filter(r=>r.candidate>r.regular+1e-6).length,
    maxHeld:maximum(rows.map(r=>r.held)),residualDelta:maximum(rows.map(r=>r.candidateResidual-r.residual)),
    accepted:duration===15 && rtt>=150 ? regular-hold>=.2 && peakDelta<=.1 : null }
}))
const csv=[Object.keys(logs[0]!).join(','),...logs.map(d=>Object.values(d).join(','))].join('\n')
writeFileSync(new URL('../trials/arena/hold.csv.gz',import.meta.url),gzipSync(csv+'\n',{level:9}))
writeFileSync(new URL('../trials/arena/hold.json',import.meta.url),JSON.stringify(results,null,2)+'\n')
console.log(logs.length,'組，輸入與權威事件重播一致')
console.log(results.filter(r=>r.accepted!==null))
