// 合成腳本不進試玩包。只在此測試端計時和保存資料。
import { mkdirSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { canStart, createBot, createState, createTrial, radii, recordReplay, replay, step, view,
  type Difficulty, type DuelSeat, type Frame, type Event, type Fighter, type Input, type Passage } from '../index.ts'
import { add, dist, length, scale, sub, unit } from '../core/geometry.ts'
import { duelProfiles, profiles } from '../ai/profiles.ts'

const legs = ['straight','close','late','return'] as const
const melee = ['walk','rush','wait','bait'] as const
const cross = ['crossRush','crossShot'] as const
const scripts = [...legs,...melee,...cross]
type Script = typeof scripts[number]
type Mode = Extract<Difficulty,'hard'|'master'>|'still'
type Range = keyof typeof radii
type Run = 'original'|'commit'|'frozen'|'blind'
const suite = process.argv[2]
assert.ok(suite==='known' || suite==='explore' || suite==='holdout')
const folder = new URL('../trials/duel/build/'+suite+'/',import.meta.url)
mkdirSync(folder,{recursive:true})
const save = (name:string,value:unknown)=>writeFileSync(new URL(name,folder), JSON.stringify(value)+'\n')
const roles = ['A','B'] as const
const ranges = ['A','B','C'] as const
const levels = ['hard','master'] as const
const initial = suite==='known'?42:suite==='explore'?102:502
const count = suite==='known'?40:suite==='explore'?6:12
const costs = new Map<string, number[]>()
const saved = new Set<string>()
function driver(script: Script, side: DuelSeat) {
  let baitAt = -1, thrown = false
  const sign = side==='A'?1:-1
  const forward = {x:sign,y:0}, across = {x:0,y:-sign}
  return (p:Fighter, q:Fighter, tick:number):Input=>{
    const dir = unit(sub(q.pos,p.pos)), d = dist(p.pos,q.pos)
    if (script==='straight') return tick ? {} : { action:{kind:'throw',dir:forward} }
    if (script==='close' || script==='late' || script==='return') {
      const start = script==='close'?18:script==='late'?24:0
      const move = script==='close' && tick<start ? forward :
        script==='late' && tick<start ? across : script==='return' && tick>=18 && tick<61 ? scale(across,-1) : undefined
      return {move, aim:dir, action:tick===start ? {kind:'throw',dir} : undefined}
    }
    if (script==='crossRush'||script==='crossShot') {
      // 兩端都繞過第一柱，換邊時依場心旋轉。
      if (tick<38) return {move:across}
      if (script==='crossShot') {
        if (!thrown && d<=6.2) {
          thrown=true
          return {action:{kind:'throw',dir}}
        }
        return {move:thrown?undefined:dir}
      }
    }
    if (script==='bait') {
      if (baitAt<0 && d<=2.4) baitAt=tick
      if (baitAt>=0 && tick-baitAt<14) return {move:scale(dir,-1),aim:dir}
    }
    const rush = script==='rush'||script==='crossRush'||(script==='wait' && tick>=37)
    const kind = rush && d>1.9 && d<=4.2 && canStart(p,'dash') ? 'dash' :
      d<=1.8 && canStart(p,'slash') ? 'slash' : undefined
    return {move:dir,aim:dir,action:kind ? {kind,dir}:undefined}
  }
}
function counters() {
  return {throws:0,out:0,back:0,blocked:0,slashes:0,dashes:0,near:0}
}
function play(seed:number, mode:Mode, script:Script, side:DuelSeat, group:Range, run:Run, fixed?:Frame[]) {
  const start = script.startsWith('cross') ? 'duel':'throw'
  const who = side==='A'?'B':'A'
  const pilot=driver(script,side), bot=createBot(Math.imul(seed,2654435761),mode)
  const trial = {radius:radii[group],tactics:run==='commit'?'commit' as const:'original' as const}
  let s = group==='A' && run!=='commit' ? createState(seed,start,'C150','harbor-1') :
    createTrial(seed,start,'C150','harbor-1',trial)
  const frames:Frame[]=[], events:Event[][]=[]
  let illegal=0, first='', min=Infinity, minOut=Infinity, at=0
  const both={ A:counters(), B:counters() }
  const profile = mode==='still'?undefined:run==='commit'?duelProfiles[mode]:profiles[mode]
  const key=mode+'-'+group+'-'+run, time=costs.get(key)??[]
  costs.set(key,time)
  while (!s.result && s.tick<(suite==='known'?120:360)) {
    const [a,b] = s.players, actor=side==='A'?a:b, rival=side==='A'?b:a
    let input: Partial<Frame>
    if (fixed) {
      const next=fixed[s.tick]
      if (!next) break
      input=next
    } else {
      const vision=view(s,who)
      if (run==='blind') delete vision.world.trial
      const before = performance.now()
      const command=bot(vision)
      const elapsed=(performance.now()-before)*1000
      if (profile && s.tick%profile.interval===0) time.push(elapsed)
      input = {[side]:pilot(actor,rival,s.tick),[who]:command}
    }
    for (const [id,p] of [[side,actor],[who,rival]] as const) {
      const x=input[id]
      if (!x) continue
      if ((x.action && (!canStart(p,x.action.kind) || (x.action.kind==='recall' && x.move && length(x.move)))) ||
        [x.action?.dir,x.aim,x.move].some(v=>v && !(length(v)<=1+1e-9)) ||
        (x.action && !length(x.action.dir))) illegal++
    }
    const trace:Passage[]=[]
    const n=step(s,input,[],trace)
    s=n.state
    events.push(n.events)
    frames.push(n.frame)
    for (const e of n.events) {
      if (e.type==='launch') both[e.id as DuelSeat].throws++
      if (e.type==='action' && e.kind==='slash') both[e.id as DuelSeat].slashes++
      if (e.type==='action' && e.kind==='dash') both[e.id as DuelSeat].dashes++
    }
    for (const shot of trace) {
      if (shot.phase==='hover') continue
      const c=both[shot.owner as DuelSeat]
      if (shot.reason==='hit') c[shot.phase]++
      if (shot.reason==='parry') c.blocked++
      if (shot.owner!==side) continue
      if (shot.phase==='out') minOut=Math.min(minOut,shot.distance)
      if (shot.distance<min) { min=shot.distance; at=s.tick }
      if (!first && shot.reason!=='clear') first=shot.reason==='hit'?shot.phase:shot.reason
    }
    if (s.result && !first) first=s.result.deaths.some(d=>d.id===side)?'lost':'other'
    if (suite==='known' && script==='straight' && first) break
  }
  const us=both[side], ai=both[who]
  if (min>trial.radius+1e-9 && min<=trial.radius+0.1 && !us.out && !us.back) us.near=1
  const result=s.result, outcome=!result?'open':!result.winner?'draw':result.winner===side?'win':'loss'
  const record=JSON.parse(JSON.stringify(recordReplay(s,frames)))
  const check=replay(record)
  const mismatch=Number(JSON.stringify(check)!==JSON.stringify({state:s,events}))
  const row={seed,mode,script,side,group,run,first:first||'other',outcome,reason:result?.reason??'none',
    tick:s.tick,min:Number.isFinite(min)?+min.toFixed(8):'',minOut:Number.isFinite(minOut)?+minOut.toFixed(8):'',at,
    ...us,aiThrows:ai.throws,aiOut:ai.out,aiBack:ai.back,aiBlocked:ai.blocked,
    aiSlashes:ai.slashes,aiDashes:ai.dashes,illegal,mismatch}
  if (suite==='holdout' && mode==='master' && run==='commit') {
    const category = us.out+us.back?'shot':us.near?'graze':outcome==='draw'?'double':
      outcome==='win'?'win':outcome==='loss'?'loss':''
    const id = group+'-'+category
    if (category && !saved.has(id)) {
      const changes=frames.flatMap((frame,i)=>JSON.stringify(frame)===JSON.stringify(frames[i-1])?[]:[[i,frame]])
      save(id+'.json',{...record,frames:undefined,ticks:s.tick,result,changes,case:row})
      saved.add(id)
    }
  }
  return {row,frames}
}

const rows: ReturnType<typeof play>['row'][]=[]
for(let seed=initial;seed<initial+count;seed++) {
  if (suite==='known') {
    for(const mode of ['still',...levels] as const) for(const script of ['straight','rush'] as const) {
      const base=play(seed,mode,script,'A','A','original')
      rows.push(base.row)
      if (mode==='still') continue
      for(const group of ranges) {
        if(group!=='A') {
          rows.push(play(seed,mode,script,'A',group,'original').row)
          if (script==='straight') {
            rows.push(play(seed,mode,script,'A',group,'blind').row)
            rows.push(play(seed,mode,script,'A',group,'frozen',base.frames).row)
          }
        }
        rows.push(play(seed,mode,script,'A',group,'commit').row)
      }
    }
  } else {
    for(const mode of levels) for(const script of scripts) for(const group of ranges)
      for(const run of ['original','commit'] as const) for(const side of roles) rows.push(play(seed,mode,script,side,group,run).row)
  }
}
const keys=Object.keys(rows[0]!) as (keyof typeof rows[number])[]
const csv=[keys.join(','), ...rows.map(r=>keys.map(k=>r[k]).join(','))].join('\n')+'\n'
writeFileSync(new URL('games.csv.gz',folder),gzipSync(csv))
const time = [...costs.entries()].filter(([,list])=>list.length).map(([name,list])=>{
  list.sort((a,b)=>a-b)
  return {name, decisions:list.length,p95us:Math.ceil(list[Math.ceil(list.length*0.95)-1]!)}
})
save('timing.json',{node:process.version,platform:process.platform,time})
console.log(suite,rows.length,'回放差異',rows.filter(r=>r.mismatch).length,'非法動作',rows.filter(r=>r.illegal).length,
  '規劃 p95 最大值 μs',Math.max(...time.map(x=>x.p95us)))
for(const mode of levels) for (const group of ranges) for(const run of ['original','commit']) {
  const set=rows.filter(r=>r.mode===mode && r.group===group && r.run===run)
  const duel=set.filter(r=>melee.some(x=>r.script===x)), shots=set.filter(r=>legs.some(x=>r.script===x))
  console.log(mode,group,run,'命中',legs.map(x=>shots.filter(r=>r.script===x && r.out+r.back).length),
    '近戰腳本 勝和負未決', ['win','draw','loss','open'].map(x=>duel.filter(r=>r.outcome===x).length))
}
if (suite!=='known') for (let i=0;i<rows.length;i+=2) {
  const a=rows[i]!, b=rows[i+1]!
  if (a.script.startsWith('cross')) {
    assert.deepEqual([a.outcome,a.reason,a.tick],[b.outcome,b.reason,b.tick])
  }
}
if (rows.some(r=>r.mismatch||r.illegal)) process.exitCode=1
