import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { strict as assert } from 'node:assert'
import { WebSocket } from 'ws'
import { network } from '../server.ts'
import { encode, type Request, type Response, type Update } from '../protocol.ts'

const server = createServer(), password = randomUUID()
const service = network(server,password)
server.listen(0,'127.0.0.1')
await once(server,'listening')
const addr = server.address()
if (!addr || typeof addr === 'string') throw Error()
const url = 'ws://127.0.0.1:' + addr.port + '/socket'
const started = performance.now()
let before = started, cpu = process.cpuUsage()
function measure(stage: string) {
  const { rss, heapUsed } = process.memoryUsage()
  const delta = process.cpuUsage(cpu), now = performance.now()
  console.log(stage, { elapsedMs:Math.round(now-started), cpuPercent:(delta.user+delta.system)/10/(now-before),
    rssMiB:rss/2**20, heapMiB:heapUsed/2**20, rooms:service.rooms.size, clients:service.ws.clients.size })
  before = now
  cpu = process.cpuUsage()
}
async function client(room?: string) {
  const ws = new WebSocket(url)
  let code = '', seq = 0, count = 0, latest: Update | undefined
  const samples: number[] = []
  function send(m: Request) { ws.send(encode(m)) }
  ws.on('message',data => {
    const m: Response = JSON.parse(data.toString())
    if (m.type === 'seat') code = m.room
    if (m.type === 'world') {
      latest = m
      if (m.phase === 'play') count++
    }
    if (m.type === 'pong') samples.push(performance.now() - m.at)
  })
  await once(ws,'open')
  send({ type:'enter',password,room })
  for (let i=0; i<100 && !latest; i++) await wait(10)
  assert.ok(latest)
  send({ type:'ready',match:latest.match, revision:latest.revision })
  return {
    code,
    move() {
      if (latest?.phase !== 'play') return
      send({ type:'input',match:latest.match,tick:latest.world.tick,seq:++seq,input:{move:{x:0,y:0},aim:{x:1,y:0}} })
      if (seq%15===1) send({ type:'ping',at:performance.now() })
    },
    close(seconds: number) {
      console.log({ inputs:seq/seconds,snapshots:count/seconds,tps:latest?.tps,
        meanRttMs:samples.reduce((a,b)=>a+b,0)/samples.length, samples:samples.length })
      ws.terminate()
    },
  }
}
try {
  await wait(1000)
  measure('空載')
  const a = await client(), b = await client(a.code)
  const start = performance.now()
  for (let i=0; i<150; i++) {
    await wait(Math.max(0,start+(i+1)*1000/30-performance.now()))
    a.move()
    b.move()
  }
  measure('雙端含客戶端')
  const seconds = (performance.now()-start)/1000
  a.close(seconds)
  b.close(seconds)
  await wait(10500)
  measure('寬限後')
  assert.equal(service.rooms.size,0)
  assert.equal(service.ws.clients.size,0)
} finally {
  service.stop()
  server.close()
}
