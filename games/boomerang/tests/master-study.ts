// 以原核心、原策略跑可重播短局。G 只在測試替身核對，不輸出遊戲回放。
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { canStart, canTurn, createBot, createSeries, other, player, radii, recordReplay, replay, settings, snapshot, step, view,
  type DuelSeat, type Event, type Frame, type LocalInput, type MapId, type Passage } from '../index.ts'
import { dist, length } from '../core/geometry.ts'
import { expand } from '../record.ts'
import { masterInput } from '../ui/master.ts'
import { guard, verifyGuard } from './master-guard.ts'
import { pilot, type Pilot, type Plan } from './master-pilot.ts'

verifyGuard()
const began=performance.now()
const split=process.argv[2]
assert.ok(split==='reference' || split==='explore' || split==='holdout' || split==='extra')
const folder=new URL('../trials/arena/build/master/'+split+'/',import.meta.url)
mkdirSync(folder,{recursive:true})
const save=(name:string,data:string)=>writeFileSync(new URL(name,folder),data+'\n')
const json=(name:string,data:unknown)=>save(name+'.json',JSON.stringify(data))
const round=(x:number)=>Math.round(x*1000)/1000
type Mode='M0'|'M1'|'G'|'hard'
type Options=Pilot & {seed:number,seat:DuelSeat,mode:Mode,map:MapId}
type Shot={
  tick:number, armed:boolean, gap:number, turn?:number, parry?:number, catch?:number, wall?:number,
  back?:number, hit?:'out'|'back', hitTick?:number, hitGap?:number, hitArmed?:boolean, sweep?:number,
  early?:'parry'|'death', endedOut?:boolean, pushHit?:boolean
}
function run(options:Options) {
  const {seed,seat,mode,map,plan}=options
  const foe=other(seat), initial=createSeries(seed,plan==='close'?'block':'duel',map,'S2')
  const bot=masterInput(createBot(Math.imul(seed,2654435761),mode==='hard'?'hard':'master'),foe,mode==='M1'?'M1':'M0')
  const decide=pilot(seat,options), advance=mode==='G'?guard[foe]:step
  const frames:Frame[]=[], events:Event[][]=[], shots:Shot[]=[], pushes:number[]=[], enemy:number[]=[]
  const key=split==='reference' && seed===4001 && seat==='A' && !options.delay && (plan==='combo'||plan==='noKick')
  const moments:unknown[]=[]
  let s=initial, repeated=0, near=0, illegal=0, offered=0, guarded=0, parries=0
  let ready=0, readyArmed=0, firstSignal:number|undefined
  const suppressed:number[]=[], attacks:number[]=[]
  let current:Shot|undefined
  const cap=plan==='repeat'||plan==='kite'?480:240
  while(!s.result && s.tick<cap) {
    const p=player(s,seat), q=player(s,foe)
    const distance=dist(p.pos,q.pos)
    if (distance<=settings.range+radii.B && canStart(p,'throw')) {
      ready++
      if (q.blade.phase==='held' && q.stance?.kind!=='throw') readyArmed++
    }
    if (q.stance?.kind==='throw' || q.blade.phase!=='held') firstSignal??=s.tick
    const input=decide(snapshot(s)), response=bot.decide(view(s,foe))
    const trace:Passage[]=[]
    const n=advance(s,{[seat]:input,[foe]:response},[],trace)
    if (mode==='G') {
      const standard=step(s,n.frame)
      assert.deepEqual(guard.control(s,n.frame),standard)
      if (standard.events.some(e=>e.type==='death' && e.cause==='slash' && e.id===seat)) {
        guarded++
        suppressed.push(s.tick+1)
      }
      else assert.deepEqual(n,standard)
      assert.ok(!n.events.some(e=>e.type==='death' && e.cause==='slash' && e.id===seat))
    }
    if (mode==='M1') {
      assert.ok(!n.events.some(e=>'id' in e && e.id===foe && (e.type==='parry'||e.type==='action' && e.kind==='slash')))
    }
    if (input.action?.kind==='throw') offered++
    if (input.turn && !n.events.some(e=>e.type==='turn' && e.id===seat)) illegal++
    for (const who of [seat,foe]) {
      const cmd:LocalInput=who===seat?input:response, a=cmd.action
      if ((a && (!canStart(player(s,who),a.kind) || !length(a.dir) ||
            (a.kind==='recall' && cmd.move && length(cmd.move)))) ||
          (cmd.turn && !canTurn(player(s,who),s.series)) ||
          [cmd.aim,cmd.move,a?.dir].some(v=>v && !(length(v)<=1+1e-9)) ||
          n.frame[who].turn!==cmd.turn || n.frame[who].action?.kind!==a?.kind) illegal++
    }
    s=n.state
    const t=s.tick, a=player(s,seat), b=player(s,foe)
    frames.push(n.frame)
    events.push(n.events)
    const endDistance=dist(a.pos,b.pos), gap=round(endDistance)
    if (Math.min(distance,endDistance)<=settings.slash) near++
    const ray=trace.find(v=>v.owner===seat)
    if (key && (n.events.length || (t>=114 && t<=118))) {
      moments.push({t,events:n.events,gap,before:q.pos,after:b.pos,ray})
    }
    for (const e of n.events) {
      if (!('id' in e)) continue
      if (e.id===foe && e.type==='launch') enemy.push(t)
      if (e.id===foe && e.type==='action' && e.kind==='slash') attacks.push(t)
      if (e.id===foe && e.type==='parry') parries++
      if (e.id!==seat) continue
      if (e.type==='push') pushes.push(t)
      if (e.type==='launch') {
        current={tick:t,armed:b.blade.phase==='held',gap}
        shots.push(current)
      }
      if (current && e.type==='turn') current.turn=t
    }
    if (current) {
      if (ray?.phase==='back' && !current.back) current.back=t
      if (ray?.reason==='hit' && ray.phase!=='hover') {
        current.hit=ray.phase
        current.hitTick=t
        current.hitGap=round(distance)
        current.sweep=round(ray.distance)
        current.hitArmed=q.blade.phase==='held'
        if (ray.phase==='back' && pushes.at(-1)===t-1) current.pushHit=true
      }
      if (ray?.reason==='parry'||ray?.reason==='catch'||ray?.reason==='wall') current[ray.reason]=t
      if (t-current.tick<=12) {
        if (ray?.reason==='parry') current.early='parry'
        else if (s.result?.deaths.some(d=>d.id===seat)) current.early='death'
      }
      if (s.result && !current.back) current.endedOut=true
      if (a.blade.phase==='down'||a.blade.phase==='held'||ray?.reason==='parry') current=undefined
    }
  }
  for (let i=1;i<bot.removed.length;i++) if (bot.removed[i]!-bot.removed[i-1]!<=3) repeated++
  if (mode==='G') {
    let copy=initial
    for (const [i,frame] of frames.entries()) {
      const n=advance(copy,frame)
      assert.deepEqual(n.frame,frame)
      assert.deepEqual(n.events,events[i])
      copy=n.state
    }
    assert.deepEqual(copy,s)
  } else {
    const record=recordReplay(s,frames)
    const {frames:_,...meta}=record
    const changes=frames.map((f,i)=>[i,f]).filter((_,i)=>!i||JSON.stringify(frames[i])!==JSON.stringify(frames[i-1]))
    const packed={...meta,ticks:s.tick,result:s.result,changes}
    for (const raw of [record,packed]) {
      const rebuilt=replay(expand(JSON.parse(JSON.stringify(raw))))
      assert.equal(JSON.stringify(rebuilt)===JSON.stringify({state:s,events}),true)
    }
    if (key) { json(plan,packed); json(plan+'-events',moments) }
    if (plan==='repeat' && mode==='M1' && seed===7104 && seat==='A') json('repeat',packed)
    if (plan==='kite' && mode==='M0' && seed===9101 && seat==='A') json('kite',packed)
  }
  assert.equal(illegal,0)
  const result=s.result
  return {...options,ticks:s.tick,ready,readyArmed,offered,shots,enemy,firstSignal,near,attacks,parries,pushes,
    removed:bot.removed,repeated,guarded,suppressed,
    win:!result?'open':!result.winner?'draw':result.winner===seat?'pilot':'bot',reason:result?.reason??null,
    slain:!!result?.deaths.some(d=>d.id===seat && d.cause==='slash'),illegal,differences:0}
}

const rows:ReturnType<typeof run>[]=[]
const range=(first:number,count:number)=>Array.from({length:count},(_,i)=>i+first)
const counter:Plan[]=['combo','noKick','natural','center']
const delays=[5,7,8,10,11,13,15]
function pairs(seeds:number[],maps:MapId[],modes:Mode[],plans:Plan[],delay?:number) {
  for (const seed of seeds) for (const map of maps) for (const mode of modes) for (const plan of plans) {
    for (const seat of ['A','B'] as const) rows.push(run({seed,map,mode,plan,seat,delay}))
  }
}
const open:MapId[]=['aurora-1']
if (split==='reference') {
  pairs([4001],open,['M0'],counter)
  pairs(range(5001,24),open,['M0'],counter)
  pairs(range(5001,24),open,['M1'],['combo'])
  pairs(range(2001,24),open,['M0','M1','G'],['close'])
  for (const delay of range(1,20)) if (delay!==9) pairs([4001],open,['M0'],['combo'],delay)
} else if (split==='extra') {
  pairs(range(9101,4),open,['M0','M1','G'],['kite'])
  pairs(range(9201,6),['aurora-1','grove-1'],['M0','M1','G'],['approach'])
} else {
  const seeds=split==='explore'?range(7101,6):range(8101,12)
  pairs(seeds,['aurora-1','grove-1'],['M0','M1','G'],['direct','offset',...counter])
  pairs(seeds,open,['M0','M1','G'],['close'])
  pairs(seeds.slice(0,4),open,['hard'],['direct','offset',...counter])
  pairs(seeds.slice(0,4),open,['M0','M1','G'],['repeat'])
  for (const delay of delays) pairs(seeds,open,['M0'],['combo'],delay)
}
save('rows.jsonl',rows.map(r=>JSON.stringify(r)).join('\n'))
console.log({split,games:rows.length,playable:rows.filter(r=>r.mode!=='G').length,
  ticks:rows.reduce((n,r)=>n+r.ticks,0),elapsedMs:Math.round(performance.now()-began),peakKiB:process.resourceUsage().maxRSS})

// 局數和鏢數各自有分母。先按腳本彙總，再依離手、命中兩個時間點分層。
type Row=typeof rows[number]
function csv(name:string, records:Record<string,string|number>[]) {
  const keys=Object.keys(records[0]!)
  save(name+'.csv',[keys.join(','),...records.map(r=>keys.map(k=>r[k]).join(','))].join('\n'))
}
function collect<T>(data:T[], key:(r:T)=>string) {
  const groups=new Map<string,T[]>()
  for (const x of data) {
    const k=key(x)
    if (!groups.has(k)) groups.set(k,[])
    groups.get(k)!.push(x)
  }
  return [...groups.values()]
}
const group=(r:Row)=>[r.map,r.mode,r.plan,r.delay??0,split==='reference' && r.seed===4001].join('/')
const base=(r:Row)=>({start:r.plan==='close'?'block':'duel',map:r.map,mode:r.mode,plan:r.plan,
  delay:r.delay??(['combo','center','noKick','natural'].includes(r.plan)?9:''),
  seedSet:split==='reference'?(r.seed===4001?'case':r.seed<4000?'close':'counter'):split})
const groups=collect(rows,group)
csv('groups',groups.map(data=>{
  const shots=data.flatMap(r=>r.shots)
  const count=(test:(r:Row)=>unknown)=>data.filter(test).length
  const sum=(f:(r:Row)=>number)=>data.reduce((v,r)=>v+f(r),0)
  const times=(test:(s:Shot)=>unknown)=>shots.filter(test).length
  return {...base(data[0]!),games:data.length,ready:count(r=>r.ready),readyArmed:count(r=>r.readyArmed),
    tryGames:count(r=>r.offered),throwGames:count(r=>r.shots.length),launch:shots.length,
    out:times(s=>s.hit==='out'),back:times(s=>s.hit==='back'),turn:times(s=>s.turn),
    earlyParry:times(s=>s.early==='parry'),earlyDeath:times(s=>s.early==='death'),
    parry:sum(r=>r.parries),caught:times(s=>s.catch),wall:times(s=>s.wall),endBeforeBack:times(s=>s.endedOut),
    slashDeaths:count(r=>r.slain),push:sum(r=>r.pushes.length),nextHit:times(s=>s.pushHit),
    wins:count(r=>r.win==='pilot'),losses:count(r=>r.win==='bot'),draw:count(r=>r.win==='draw'),open:count(r=>r.win==='open'),
    botThrowGames:count(r=>r.enemy.length),botLaunch:sum(r=>r.enemy.length),nearGames:count(r=>r.near),nearTicks:sum(r=>r.near),
    removed:sum(r=>r.removed.length),removedGames:count(r=>r.removed.length),repeated:sum(r=>r.repeated),
    guardedTicks:sum(r=>r.guarded),ticks:sum(r=>r.ticks),illegal:sum(r=>r.illegal),differences:sum(r=>r.differences)}
}))
const band=(gap:number)=>gap<=1.45?'0-1.45':gap<=4?'1.45-4':gap<=6?'4-6':'6+'
csv('distances',groups.flatMap(data=>{
  const shots=data.flatMap(r=>r.shots)
  return collect(shots,s=>[s.armed,band(s.gap),s.hitArmed, s.hitGap===undefined?'':band(s.hitGap)].join('/')).map(list=>{
    const x=list[0]!
    return {...base(data[0]!),releaseArmed:Number(x.armed),releaseGap:band(x.gap),
      hitArmed:x.hitArmed===undefined?'':Number(x.hitArmed),hitGap:x.hitGap===undefined?'':band(x.hitGap),
      launches:list.length,out:list.filter(s=>s.hit==='out').length,back:list.filter(s=>s.hit==='back').length}
  })
}))
