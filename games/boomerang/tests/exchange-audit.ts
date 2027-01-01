// 讀回先前攻防掃描的每個條件。檢查新紀錄和三個獨立時間欄位是否一致。
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync, gzipSync } from 'node:zlib'
import { Exchange } from '../ui/exchange.ts'
import { cases, links, modes, runTrial, seats } from './arena-link.ts'

const file=(name:string)=>new URL('../trials/arena/'+name,import.meta.url)
const [header,...lines]=gunzipSync(readFileSync(file('fairness.csv.gz'))).toString('utf8').trim().split('\n')
const keys=header!.split(',')
const summary=()=>({ trials:0,ticks:0,sent:0,shown:0,received:0,parry:0,onlyScreen:0,onlyServer:0,both:0,neither:0,repeated:0 })
const counts={'D+':summary(),B:summary()}
const output=[]
assert.equal(lines.length,9900)
for (const [i,line] of lines.entries()) {
  const parts=line.split(',')
  const ref=Object.fromEntries(keys.map((k,n)=>[k,parts[n]]))
  const link=links.find(l=>l.kind===ref.link && l.rtt===Number(ref.rtt))
  const mode=modes.find(v=>v===ref.mode), attacker=seats.find(v=>v===ref.attacker), exercise=cases.find(v=>v===ref.exercise)
  assert.ok(link && mode && attacker && exercise)
  const trace=new Exchange()
  const { row }=runTrial({mode,link,attacker,exercise,wait:Number(ref.wait)},false,trace)
  assert.deepEqual(Object.keys(row),keys)
  assert.equal(Object.values(row).join(','),line,'攻防重播第 '+(i+1)+' 列')
  const { rows,note }=trace.read()
  assert.equal(note,'')
  assert.ok(rows.length<=12)
  const sent=rows.filter(m=>m.source==='sent').length
  const shown=rows.filter(m=>m.source==='frame').length
  const received=rows.filter(m=>m.source==='server' && /刻 (揮砍|衝刺|蓄力)$/.test(m.text)).length
  const parry=rows.filter(m=>m.source==='server' && m.text.endsWith('格擋成功')).length
  assert.equal(sent,Number(row.bPress>=0),line)
  assert.equal(Boolean(shown),row.bVisible>=0,line)
  assert.equal(received,Number(row.bConfirm>=0),line)
  assert.equal(parry,Number(row.parry>=0),line)
  const n=counts[mode]
  n.trials++
  n.ticks+=row.ticks
  n.sent+=sent
  n.shown+=Number(shown>0)
  n.received+=received
  n.parry+=parry
  if (shown>1) n.repeated++
  if (sent) n[shown ? received ? 'both' : 'onlyScreen' : received ? 'onlyServer' : 'neither']++
  // 索引從 1 起算，對應原始表不含表頭的列次。全是合成輸入，未存連線內容。
  output.push([i+1,...rows.map(r=>[r.time,r.source,r.text])])
  if ((i+1)%990===0) console.log(i+1,'組一致')
}
writeFileSync(file('exchange.json.gz'),gzipSync(JSON.stringify(output)+'\n',{level:9}))
console.log(counts)
