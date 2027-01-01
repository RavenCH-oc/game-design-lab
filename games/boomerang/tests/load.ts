// 父程序只扮演壓測端。每組另開乾淨伺服器子程序，包含原 WebSocket 解析與序列化。
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { writeFileSync, mkdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { setTimeout as wait } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { encode, leaveCode, type Request, type Update, type Response, type Setup } from '../protocol.ts'
import { mapIds, type Input, type Seat } from '../index.ts'
import { outgoing } from '../ui/perspective.ts'

type Plan = { mode:'B'|'D+', rooms:number, seats:2|4, humans:1|2|4, seconds:number }
type Metric = { elapsed:number,cpu:number,utilization:number,p95:number,p99:number,max:number,rss:number,heap:number,
  heapTotal:number,external:number,rooms:number,playing:number,clients:number,minTps:number,maxTps:number,queued:number,frames:number }
type Meter = { up:number,down:number,inputs:number,snaps:number,delays:number[],errors:number }
const fresh = ():Meter=>({up:0,down:0,inputs:0,snaps:0,delays:[],errors:0})
const avg=(ns:number[])=>ns.reduce((n,x)=>n+x,0)/Math.max(1,ns.length)
const p95=(ns:number[])=>[...ns].sort((a,b)=>a-b)[Math.ceil(ns.length*.95)-1]??0
const rounded=(x:number)=>Math.round(x*1000)/1000
async function until(condition:()=>boolean,name:string,limit=5000) {
  const start=performance.now()
  while (!condition()) {
    if (performance.now()-start>limit) throw Error('量測階段逾時 '+name)
    await wait(8)
  }
}

async function engine() {
  const child=fork(new URL('load-server.ts',import.meta.url),[],{execArgv:['--expose-gc'],silent:true})
  const sockets=new Set<WebSocket>()
  const stopped=once(child,'exit')
  async function close() {
    for (const socket of sockets) if (socket.readyState!==WebSocket.CLOSED) socket.terminate()
    if (child.connected) child.send('stop')
    const safety=setTimeout(()=>child.kill(),3000)
    try { await stopped } finally { clearTimeout(safety) }
  }
  try {
    const startup=await Promise.race([once(child,'message',{signal:AbortSignal.timeout(10000)}),
      stopped.then(()=>{throw Error('本機量測子程序提前結束')})])
    const {port,password}=startup[0] as {port:number,password:string}
    const sample=async (gc=false)=>{
      const response=once(child,'message',{signal:AbortSignal.timeout(8000)})
      child.send(gc?'gc':'sample')
      return (await response)[0] as Metric
    }
    let meter=fresh()
    function counters() {
      const old=meter
      meter=fresh()
      return old
    }
    async function open(options:{room?:string,token?:string,setup?:Setup}) {
      const ws=new WebSocket('ws://127.0.0.1:'+port+'/socket')
      sockets.add(ws)
      ws.on('error',()=>meter.errors++)
      ws.on('close',()=>sockets.delete(ws))
      let latest:Update|undefined,room='',token='',seat:Seat='A',rounds=0,total=0,seq=0
      let auto=false,lastReady='',ends=0
      function send(message:Request) {
        const raw=encode(message)
        if (ws.readyState!==ws.OPEN) { meter.errors++; return }
        meter.up+=Buffer.byteLength(raw)
        if (message.type==='input') meter.inputs++
        ws.send(raw)
      }
      function ready() {
        const m=latest!
        if (lastReady===m.match) return
        lastReady=m.match
        send({type:'ready',match:m.match,revision:m.revision})
      }
      ws.on('message',data=>{
        const raw=data.toString()
        meter.down+=Buffer.byteLength(raw)
        const m=JSON.parse(raw) as Response
        if (m.type==='seat') { room=m.room; token=m.token; seat=m.seat }
        if (m.type==='pong') meter.delays.push(performance.now()-m.at)
        if (m.type!=='world') return
        meter.snaps++
        if (m.phase==='play' && latest?.match!==m.match) { rounds++; seq=0 }
        total+=m.world.tick-(latest?.match===m.match?latest.world.tick:0)
        if (m.phase==='end' && latest?.phase!=='end') ends++
        latest=m
        seq=Math.max(seq,m.ack)
        if (auto && m.phase==='end') ready()
      })
      await once(ws,'open',{signal:AbortSignal.timeout(5000)})
      send({type:'enter',password,...options})
      await until(()=>!!latest,'收第一包')
      function input(value:Input) {
        const m=latest!
        if (m.phase!=='play') return
        send({type:'input',match:m.match,seq:++seq,tick:m.world.tick,input:outgoing(seat,value)})
      }
      return {
        ws,room,token,seat,send,ready,input,
        latest:()=>latest!,steps:()=>total,rounds:()=>rounds,ends:()=>ends,
        rematch:()=>{auto=true},
        leave() {
          auto=false
          send({type:'leave',match:latest!.match})
          ws.close(leaveCode)
        },
        drive(i:number,offset:number) {
          const m=latest!, self=m.world.players.find(p=>p.id===seat)!
          if (i%30===offset%30) send({type:'ping',at:performance.now()})
          if (m.phase!=='play'||self.dead) return
          const dir={x:1,y:0}
          const phase=(i+offset)%60
          // 兩隊皆向中線投，四人場同側向同方向投。受限的鐘擺移動保持長期活躍。
          const value:Input={aim:dir,move:{x:phase<30 ? .18 : -.18,y:0}}
          if (phase===0 && self.blade.phase==='held') value.action={kind:'throw',dir}
          if (phase===15) value.action={kind:self.blade.phase==='held'?'slash':'kick',dir}
          if (phase>=25 && phase<=48 && self.blade.phase==='down') {
            value.move=undefined
            if (!self.stance && phase===25) value.action={kind:'recall',dir}
          }
          input(value)
        },
      }
    }
    return {close,sample,open,counters}
  } catch (e) { await close(); throw e }
}
type Engine = Awaited<ReturnType<typeof engine>>
type Client = Awaited<ReturnType<Engine['open']>>
async function create(e:Engine,plan:Plan,index:number) {
  const a=await e.open({setup:{seats:plan.seats,humans:plan.humans,level:'normal',mapId:mapIds[index%mapIds.length]!}})
  const group=[a]
  if (plan.mode==='B') {
    a.send({type:'select',match:a.latest().match,mode:'B'})
    await until(()=>a.latest().mode==='B','備選 B')
  }
  for (let i=1;i<plan.humans;i++) group.push(await e.open({room:a.room}))
  return group
}
async function empty(e:Engine) {
  for (let i=0;i<60;i++) {
    const m=await e.sample()
    if (!m.rooms && !m.clients) {
      await wait(300)
      const released=await e.sample(true)
      assert.equal(released.frames+released.rooms+released.clients+released.queued,0)
      return released
    }
    await wait(50)
  }
  const m=await e.sample()
  throw Error('測試房間未釋放 '+JSON.stringify({rooms:m.rooms,peers:m.clients,playing:m.playing,frames:m.frames,clock:m.minTps}))
}

const setup=(rooms:number,mode:Plan['mode']='D+',seats:2|4=2,humans:Plan['humans']=2):Plan=>({rooms,mode,seats,humans,seconds:8})
async function load(plan:Plan) {
  const e=await engine()
  try {
    await wait(1000)
    const idle=await e.sample(true)
    const groups:Client[][]=[]
    for (let i=0;i<plan.rooms;i+=5) {
      const tasks=Array.from({length:Math.min(5,plan.rooms-i)},(_,j)=>create(e,plan,i+j))
      groups.push(...await Promise.all(tasks))
    }
    const clients=groups.flat()
    for (const c of clients) { c.rematch(); c.ready() }
    await until(()=>clients.every(c=>c.rounds()>0),'全員開局')
    const interval=1000/30
    let n=0,due=performance.now()
    const drive=async()=>{
      due+=interval
      await wait(Math.max(0,due-performance.now()))
      if (performance.now()-due>=interval) due=performance.now()
      clients.forEach((c,i)=>c.drive(n,Math.floor(i/plan.humans)*7%60))
      n++
    }
    while (n<60) await drive()
    const warm=await e.sample()
    let previous=groups.map(g=>g[0]!.steps()),last=performance.now(),cpu=process.cpuUsage()
    e.counters()
    const samples=[]
    for (let second=1;second<=plan.seconds;second++) {
      for (let i=0;i<30;i++) await drive()
      const server=await e.sample(),m=e.counters(),current=performance.now(),used=process.cpuUsage(cpu)
      const elapsed=current-last
      const steps=groups.map(g=>g[0]!.steps())
      const rates=steps.map((v,i)=>(v-previous[i]!)*1000/elapsed)
      previous=steps
      last=current
      cpu=process.cpuUsage()
      samples.push({second,server,driverCpu:(used.user+used.system)/10/elapsed,driverRss:process.memoryUsage().rss/2**20,
        ms:elapsed,steps:avg(rates),lowest:Math.min(...rates),highest:Math.max(...rates),
        clientInputHz:m.inputs*1000/elapsed/clients.length,clientWorldHz:m.snaps*1000/elapsed/clients.length,
        upBps:m.up*1000/elapsed,downBps:m.down*1000/elapsed,rtt95:p95(m.delays),pings:m.delays.length,errors:m.errors})
      assert.equal(server.clients,clients.length)
      assert.equal(server.rooms,plan.rooms)
      assert.equal(m.errors,0)
      assert.ok(server.rss-idle.rss<256,'超過 256 MiB 增量，停止加壓')
      assert.ok(second<2 || samples.slice(-2).some(s=>s.steps>=54),'連續兩秒低於 54 TPS，停止加壓')
    }
    const rounds=groups.reduce((n,g)=>n+g[0]!.rounds(),0)
    for (const c of clients) c.leave()
    const released=await empty(e).catch(error=>{
      console.error('離場後各端狀態',clients.map(c=>[c.ws.readyState,c.rounds(),c.ends(),c.latest().phase,c.latest().world.tick]))
      throw error
    })
    const peak=Math.max(...samples.map(s=>s.server.rss)), increment=peak-idle.rss
    const info={...plan,rounds,
      cpu:avg(samples.map(s=>s.server.cpu)),driver:avg(samples.map(s=>s.driverCpu)),
      steps:avg(samples.map(s=>s.steps)),minSec:Math.min(...samples.map(s=>s.steps)),
      worstLoop95:Math.max(...samples.map(s=>s.server.p95)),worstLoop99:Math.max(...samples.map(s=>s.server.p99)),
      peak,increment,perRoom:increment/plan.rooms,peakHeap:Math.max(...samples.map(s=>s.server.heap)),
      upKiB:avg(samples.map(s=>s.upBps))/1024,downKiB:avg(samples.map(s=>s.downBps))/1024,
      ping95:p95(samples.map(s=>s.rtt95)),releasedHeap:released.heap,releasedRss:released.rss}
    return {info,idle,warm,samples,released}
  } finally { await e.close() }
}

async function cycles() {
  const e=await engine()
  try {
    const idle=await e.sample(true),samples=[]
    for (let i=0;i<6;i++) {
      const group=await create(e,setup(1),i), a=group[0]!
      let b=group[1]!
      for (let turn=1;turn<=4;turn++) {
        a.ready(); b.ready()
        await until(()=>a.rounds()===turn && b.latest().phase==='play','再戰開局')
        const {room,token}=b
        b.ws.terminate()
        await until(()=>a.latest().connected.length===1,'斷線')
        b=await e.open({room,token})
        assert.equal(b.seat,'B')
        assert.ok(b.token!==token)
        await until(()=>b.latest().world.tick>=3,'新快照')
        a.input({action:{kind:'dash',dir:{x:-1,y:0}}})
        await until(()=>a.latest().phase==='end' && b.latest().phase==='end','再戰終局')
        assert.equal(a.latest().world.result?.winner,'B')
        await wait(120)
      }
      a.leave(); b.leave()
      samples.push(await empty(e))
    }
    return {idle,samples,finished:24,reconnects:24}
  } finally { await e.close() }
}
async function slowReader(plan:Plan) {
  const e=await engine()
  try {
    const idle=await e.sample(true)
    const group=await create(e,plan,0)
    for (const c of group) c.ready()
    await until(()=>group.every(c=>c.latest().phase==='play'),'慢端開局')
    const lagging=group.pop()!, a=group[0]!
    const beginning=performance.now(), start=a.steps()
    const before=lagging.steps(), samples=[]
    lagging.ws.pause()
    while (a.latest().connected.length===plan.humans) {
      await wait(100)
      samples.push(await e.sample())
      assert.ok(performance.now()-beginning<8000,'服務未及時隔離停收端')
    }
    const elapsed=performance.now()-beginning
    const steady=(a.steps()-start)*1000/elapsed
    assert.ok(steady>=54,'慢端影響其他玩家')
    assert.equal(lagging.steps(),before)
    assert.ok(group.every(c=>c.ws.readyState===WebSocket.OPEN && c.latest().phase==='play'))
    const progress=a.steps()
    lagging.ws.terminate()
    const recovered=await e.open({room:a.room,token:lagging.token})
    assert.equal(recovered.seat,lagging.seat)
    assert.notEqual(recovered.token,lagging.token)
    assert.equal(recovered.latest().world.players.length,plan.seats)
    assert.ok(recovered.steps()>=progress)
    await until(()=>recovered.steps()>=progress+9 && a.latest().connected.length===plan.humans,'慢端回原席')
    const recovery=performance.now()-beginning-elapsed
    for (const c of [...group,recovered]) c.leave()
    const released=await empty(e)
    const info={mode:plan.mode,seats:plan.seats,elapsed,steady,progress,recovery,received:recovered.steps(),
      peakQueued:Math.max(...samples.map(s=>s.queued))}
    return {info,idle,samples,released}
  } finally { await e.close() }
}
const args=process.argv.slice(2)
const quick=args.includes('--quick')
const sustained=args.includes('--sustained'), slow=args.includes('--slow')
const plans=sustained?(['D+','B','B','D+'] as const).map(m=>({...setup(10,m),seconds:60})):
  quick?[args.includes('--mixed')?setup(5,'D+',4,1):setup(1)]:
  [...[1,5,10,20,50].map(n=>setup(n)),setup(10,'B'),setup(10,'D+',4,4),setup(5,'D+',4,1),setup(10,'D+',4,1)]
const folder=new URL(quick?'../trials/arena/build/':'../trials/arena/',import.meta.url)
mkdirSync(folder,{recursive:true})
const results:Awaited<ReturnType<typeof load>>[]=[]
const format=(value:unknown)=>JSON.stringify(value,(_key,v)=>typeof v==='number'?rounded(v):v,2)+'\n'
function save(extra?:Awaited<ReturnType<typeof cycles>>) {
  const data={node:process.version,platform:process.platform,arch:process.arch,results,cycles:extra}
  if (sustained) {
    writeFileSync(new URL('sustained.json.gz',folder),gzipSync(format(data),{level:9}))
    writeFileSync(new URL('sustained.json',folder),format(results.map(({info})=>info)))
  } else writeFileSync(new URL('load.json',folder),format(data))
}
if (slow) {
  const readings=[]
  for (const plan of [setup(1),setup(1,'B',4,4)]) {
    const r=await slowReader(plan)
    readings.push(r)
    console.log(format(r.info))
    writeFileSync(new URL('slow.json.gz',folder),gzipSync(format(readings),{level:9}))
  }
} else if (!args.includes('--cycles')) for (const plan of plans) {
  const result=await load(plan)
  results.push(result)
  save()
  console.log(JSON.stringify(result.info,(_key,v)=>typeof v==='number'?rounded(v):v))
}
if (!slow && !sustained && (!quick || args.includes('--cycles'))) {
  const result=await cycles()
  if (!args.includes('--cycles')) save(result)
  console.log(result.finished+' 場再戰與重連通過，釋放後 heap MiB',result.samples.map(v=>rounded(v.heap)))
}
