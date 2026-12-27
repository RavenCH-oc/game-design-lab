// 固定短局。先比較五檔相同腳本，再在 S2、S4 各加一組同開局的實按折返。
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { canStart, canTurn, createBot, createSeries, other, player, recordReplay, replay, seriesIds,
  step, view, type DuelSeat, type Event, type Frame, type LocalInput, type Passage, type Series, type State } from '../index.ts'
import { dist, length, sub, unit } from '../core/geometry.ts'
import { expand } from '../record.ts'

const plans=['straight','late','strafe','rush','bend'] as const
type Plan=typeof plans[number]|'turn'|'far'|'farTurn'
type Level='hard'|'master'
const split=process.argv[2]
assert.ok(split==='explore'||split==='holdout')
const seeds=split==='explore'?[102,103]:[502,503]
const folder=new URL('../trials/arena/build/series/'+split+'/',import.meta.url)
mkdirSync(folder,{recursive:true})
const save=(file:string,data:string)=>writeFileSync(new URL(file,folder),data+'\n')

function script(s:State,seat:DuelSeat,plan:Plan):LocalInput {
  const p=player(s,seat), q=player(s,other(seat)), t=s.tick
  const dir=unit(sub(q.pos,p.pos)), sign=seat==='A'?1:-1
  if(plan==='rush'){
    const d=dist(q.pos,p.pos)
    const kind=d>1.9 && d<=4.2 && canStart(p,'dash') ? 'dash' : d<=1.8 && canStart(p,'slash') ? 'slash' : undefined
    return {move:dir,aim:dir,action:kind?{kind,dir}:undefined}
  }
  const fire=plan==='late'||plan==='strafe'?24:0
  const move=plan==='strafe' && t<24 ? {x:0,y:-sign} :
    (plan==='bend'||plan==='turn') && t>=18 && t<61 ? {x:0,y:sign} : undefined
  if((plan==='turn'||plan==='farTurn') && t===21 && canTurn(p,s.series)) return {move,aim:dir,turn:true}
  return {aim:dir,move,action:t===fire && canStart(p,'throw')?{kind:'throw',dir}:undefined}
}
function counts() {
  return {launch:0,out:0,back:0,turn:0,parry:0,combo:0,unarmed:0,slash:0,kick:0}
}
function play(level:Level,seed:number,seat:DuelSeat,id:Series,plan:Plan) {
  let s=createSeries(seed,plan==='far'||plan==='farTurn'?'duel':'block','aurora-1',id)
  const foe=other(seat), bot=createBot(Math.imul(seed,2654435761),level)
  const counters={A:counts(),B:counts()}, blocked={A:false,B:false}
  const frames:Frame[]=[], events:Event[][]=[]
  let illegal=0
  while(!s.result && s.tick<180) {
    const input:Partial<Frame>={[seat]:script(s,seat,plan),[foe]:bot(view(s,foe))}
    const traces:Passage[]=[]
    const n=step(s,input,[],traces)
    for(const who of [seat,foe]){
      const cmd=input[who]!, p=player(s,who)
      if((cmd.action && (!canStart(p,cmd.action.kind) || !length(cmd.action.dir) ||
          (cmd.action.kind==='recall' && cmd.move && length(cmd.move)))) ||
          [cmd.move,cmd.aim,cmd.action?.dir].some(v=>v && !(length(v)<=1+1e-9)) ||
          (cmd.turn && !canTurn(p,s.series)) || n.frame[who].turn!==cmd.turn ||
          n.frame[who].action?.kind!==cmd.action?.kind) illegal++
      if (player(n.state,who).blade.phase!=='held') counters[who].unarmed++
    }
    s=n.state
    events.push(n.events)
    frames.push(n.frame)
    for(const e of n.events){
      if(!('id' in e)) continue
      const who=e.id as DuelSeat, stats=counters[who]
      if(e.type==='launch'||e.type==='turn'||e.type==='parry') stats[e.type]++
      if(e.type==='action' && e.kind==='slash') blocked[who]=false
      if(e.type==='parry') blocked[who]=true
      if(e.type==='death' && (e.cause==='slash'||e.cause==='kick')){
        const attacker=other(who)
        counters[attacker][e.cause]++
        if(e.cause==='slash' && blocked[attacker]) counters[attacker].combo++
      }
    }
    for(const t of traces) if(t.reason==='hit' && t.phase!=='hover') counters[t.owner as DuelSeat][t.phase]++
  }
  const round=recordReplay(s,frames)
  const {frames:_,...meta}=round
  const changes=frames.map((f,i)=>[i,f]).filter((_,i)=>!i||JSON.stringify(frames[i])!==JSON.stringify(frames[i-1]))
  const compressed={...meta,ticks:s.tick,result:s.result,changes}
  const expected=JSON.stringify({state:s,events})
  let differences=0
  for(const value of [round,compressed]){
    const record=expand(JSON.parse(JSON.stringify(value)))
    if(JSON.stringify(replay(record))!==expected) differences++
  }
  const winner=!s.result?'pending':!s.result.winner?'draw':s.result.winner===seat?'pilot':'bot'
  const row={level,seed,seat,id,plan,ticks:s.tick,winner,reason:s.result?.reason??null,
    pilot:counters[seat],bot:counters[foe],illegal,differences}
  return {row,compressed}
}

const runs=[]
for(const level of ['hard','master'] as const) for(const seed of seeds) for(const seat of ['A','B'] as const) {
  for(const id of seriesIds) for(const plan of plans) runs.push(play(level,seed,seat,id,plan))
  for(const id of ['S2','S4'] as const) {
    runs.push(play(level,seed,seat,id,'turn'))
    // 四公尺開局若已被擋，不能再按。另用原生十三公尺開局補測按鍵因果。
    for (const plan of ['far','farTurn'] as const) runs.push(play(level,seed,seat,id,plan))
  }
}
const rows=runs.map(r=>r.row)
save('rows.jsonl',rows.map(r=>JSON.stringify(r)).join('\n'))
assert.equal(rows.reduce((n,r)=>n+r.illegal+r.differences+r.bot.turn,0),0)
const report=[]
for(const level of ['hard','master']) for(const id of seriesIds) {
  for(const type of (id==='S2'||id==='S4'?['common','bend','turn','far','farTurn']:['common'])) {
    const group=rows.filter(r=>r.level===level && r.id===id && (type==='common'?r.plan!=='turn' && !r.plan.startsWith('far'):r.plan===type))
    const total=(which:'pilot'|'bot')=>{
      const sum=counts()
      for(const key of Object.keys(sum) as (keyof typeof sum)[]) for(const r of group) sum[key]+=r[which][key]
      return sum
    }
    report.push({level,id,type,n:group.length,pilot:total('pilot'),bot:total('bot'),
      ticks:group.reduce((n,r)=>n+r.ticks,0),pending:group.filter(r=>r.winner==='pending').length,
      illegal:group.reduce((n,r)=>n+r.illegal,0),differences:group.reduce((n,r)=>n+r.differences,0)})
  }
}
save('summary.json',JSON.stringify(report,null,2))
// 按固定順序取第一對，另保留擋斬消失但仍落敗的反例。
const examples=[]
for(const label of ['close','far','parry'] as const){
  for(const {row:a,compressed:rec} of runs){
    if(label==='parry' ? !(a.id==='S0' && a.bot.combo) :
      !(a.plan===(label==='close'?'turn':'farTurn') && a.pilot.turn)) continue
    const pair=runs.find(({row:b})=>a.seat===b.seat && a.level===b.level && a.seed===b.seed &&
      (label==='parry'?b.id==='S3' && a.plan===b.plan && b.winner==='bot' && !b.bot.combo :
        b.id===a.id && b.plan===(label==='close'?'bend':'far')))
    if(!pair) continue
    examples.push([label,a.level,a.seed,a.seat,a.id,a.plan,a.reason,pair.row.reason])
    save(label+'-'+(label==='parry'?'S0':'turn')+'.json',JSON.stringify(rec))
    save(label+'-'+(label==='parry'?'S3':'natural')+'.json',JSON.stringify(pair.compressed))
    break
  }
}
console.log({split,games:rows.length,turns:rows.reduce((n,r)=>n+r.pilot.turn,0),examples})
