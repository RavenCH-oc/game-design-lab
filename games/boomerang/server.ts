import { randomBytes } from 'node:crypto'
import type { IncomingMessage, Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocketServer } from 'ws'
import { decode, encode, leaveCode, roomClosedCode, type Mode } from './protocol.ts'
import { Room, type Peer } from './room.ts'
import type { Seat } from './index.ts'

const secret = () => randomBytes(16).toString('hex')
const now = () => performance.now()

export type ServiceOptions = {
  graceMs?: 10000 | 30000
  initialMode?: Mode
  // 僅合成壓測端主動傳入；一般啟動仍限制六房、十二條連線。
  benchmarkRooms?: 10 | 20 | 50
}

export function network(server: Server, password: string, options: ServiceOptions = {}) {
  const maxRooms = options.benchmarkRooms ?? 6
  const maxClients = options.benchmarkRooms ? 4 * maxRooms : 12
  const rooms = new Map<string, Room>()
  const ws = new WebSocketServer({ noServer: true, maxPayload: 1024, autoPong: false })
  let failures = 0, reset = now() + 60_000
  let stopped = false
  function upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    if (now() >= reset) { failures = 0; reset = now() + 60_000 }
    if (!['/socket','/.proxy/socket'].includes(req.url ?? '') || ws.clients.size >= maxClients || failures >= 12) {
      socket.destroy()
      return
    }
    ws.handleUpgrade(req, socket, head, client => {
      let room: Room | undefined, seat: Seat | undefined
      let start = now(), count = 0, controls = 0, alive = start
      const peer: Peer = {
        close(reason) {
          if (reason === 'released' && client.readyState === client.OPEN && client.bufferedAmount <= 65536) {
            client.close(roomClosedCode)
          } else client.terminate()
        },
        send(m) {
          if (client.bufferedAmount > 65536) return peer.close()
          if (client.readyState === client.OPEN) client.send(encode(m))
        },
      }
      const heartbeat = setInterval(() => {
        if (!seat || now() - alive > 4000) peer.close()
        else if (client.readyState === client.OPEN) client.ping()
      }, 2000)
      client.on('pong', () => { alive = now() })
      client.on('error', () => peer.close())
      client.on('close', code => {
        clearInterval(heartbeat)
        if (seat) room?.detach(seat, peer, now(), code === leaveCode)
      })
      client.on('message', (raw, binary) => {
        if (client.readyState !== client.OPEN) return
        const time = now()
        if (time - start >= 1000) { start = time; count = controls = 0 }
        if (++count > 75 || binary) return peer.close()
        const m = decode(raw.toString())
        if (!m || (m.type !== 'input' && ++controls > 8)) return peer.close()
        if (!room || !seat) {
          if (m.type !== 'enter' || m.password !== password || failures >= 12) {
            failures++
            return peer.close()
          }
          let code = m.room
          if (!code) {
            if (rooms.size >= maxRooms) return peer.close()
            do { code = randomBytes(3).toString('hex').toUpperCase() } while (rooms.has(code))
            rooms.set(code, new Room(time, secret, {
              setup: m.setup, mode: options.initialMode, graceMs: options.graceMs,
              seed: randomBytes(4).readUInt32LE(),
            }))
          }
          room = rooms.get(code)
          seat = room?.attach(peer, time, m.token, m.actor)
          if (!room || !seat) { failures++; return peer.close(m.token ? 'released' : undefined) }
          peer.send({ type: 'seat', room: code, seat, token: room.slots[seat].token })
          room.publish()
          return
        }
        if (room.slots[seat].peer !== peer) return peer.close()
        if (m.type === 'ping') peer.send({ type: 'pong', at: m.at })
        else if (m.type === 'select') room.select(seat, m.match, m.mode)
        else if (m.type === 'actor') room.actor(seat, m.match, m.actor)
        else if (m.type === 'map') room.map(seat, m.match, m.mapId)
        else if (m.type === 'leave' && m.match === room.match) {
          room.detach(seat, peer, time, true)
          peer.close()
        }
        else if (m.type === 'ready') room.ready(seat, m.match, m.revision)
        else if (m.type === 'input') room.input(seat, m)
        else if (m.type === 'sync' && m.match === room.match) room.publish([], seat)
      })
    })
  }
  server.on('upgrade', upgrade)
  // 全部房間共用單調時鐘。每輪最多追 250 ms，TPS 只數實際執行的步數。
  let last = now(), budget = 0, sample = last
  const ticks = new Map<Room, number>()
  const clock = setInterval(() => {
    const time = now()
    budget += Math.min(250, time - last)
    last = time
    while (budget >= 1000 / 60) {
      budget -= 1000 / 60
      for (const [code, room] of rooms) {
        if (room.phase === 'play') ticks.set(room, (ticks.get(room) ?? 0) + 1)
        if (!room.advance(time)) {
          room.dispose()
          rooms.delete(code)
          ticks.delete(room)
        }
      }
    }
    if (time - sample >= 1000) {
      for (const room of rooms.values()) room.tps = Math.round((ticks.get(room) ?? 0) * 1000 / (time - sample))
      ticks.clear()
      sample = time
    }
  }, 5)
  return {
    rooms, ws,
    stop() {
      if (stopped) return
      stopped = true
      server.off('upgrade', upgrade)
      clearInterval(clock)
      for (const room of rooms.values()) room.dispose()
      rooms.clear()
      ticks.clear()
      for (const client of ws.clients) client.terminate()
      ws.close()
    },
  }
}
