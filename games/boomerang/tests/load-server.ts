// 只可由同機量測父程序開啟。伺服器只接收測試階段名稱，沒有外部控制介面。
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { network } from '../server.ts'

if (!process.send || !process.connected || !global.gc) throw Error('請執行 tests/load.ts')
const server = createServer()
const password = randomUUID()
const service = network(server,password,{ benchmarkRooms:50 })
server.listen(0,'127.0.0.1')
await once(server,'listening')
const address = server.address()
if (!address || typeof address==='string') throw Error('本機啟動失敗')
const monitor=monitorEventLoopDelay({resolution:1})
monitor.enable()
let prior=performance.now(), cpu=process.cpuUsage(), loop=performance.eventLoopUtilization()
let closed=false
function stop() {
  if (closed) return
  closed=true
  monitor.disable()
  service.stop()
  server.close()
  server.closeAllConnections()
  if (process.connected) process.disconnect?.()
}
process.once('disconnect',stop)
process.on('message',(stage:unknown)=>{
  if (stage==='stop') return stop()
  if (stage!=='sample' && stage!=='gc') return
  if (stage==='gc') global.gc!()
  const now=performance.now(), elapsed=now-prior
  const usage=process.cpuUsage(cpu), busy=performance.eventLoopUtilization(loop)
  const {rss,heapUsed,external,heapTotal}=process.memoryUsage()
  const rooms=[...service.rooms.values()]
  const tps=rooms.map(r=>r.tps)
  const sockets=[...service.ws.clients]
  process.send!({
    elapsed,cpu:(usage.user+usage.system)/10/elapsed,utilization:busy.utilization*100,
    p95:monitor.percentile(95)/1e6,p99:monitor.percentile(99)/1e6,max:monitor.max/1e6,
    rss:rss/2**20,heap:heapUsed/2**20,heapTotal:heapTotal/2**20,external:external/2**20,
    rooms:rooms.length,playing:rooms.filter(r=>r.phase==='play').length,clients:sockets.length,
    minTps:tps.length?Math.min(...tps):0,maxTps:Math.max(...tps,0),
    frames:rooms.reduce((n,r)=>n+r.frames.length,0),
    queued:sockets.reduce((n,c)=>n+c.bufferedAmount,0),
  })
  monitor.reset()
  prior=now
  cpu=process.cpuUsage()
  loop=performance.eventLoopUtilization()
})
process.send({port:address.port,password})
