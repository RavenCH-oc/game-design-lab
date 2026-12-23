import type { Event, Input, Seat, Snapshot } from '../index.ts'
import { encode, grace, version, type Request, type Response, type Update } from '../protocol.ts'
import { el } from './input.ts'
import { localView, outgoing } from './perspective.ts'

type Hooks = {
  enter: () => void, leave: () => void, clear: () => void, consume: () => Input,
  apply: (world: Snapshot, events: Event[], fresh: boolean, playing: boolean) => void
}
export function online(h: Hooks) {
  const lobby = el<HTMLDialogElement>('lobby'), status = el('connection')
  const password = el<HTMLInputElement>('password'), code = el<HTMLInputElement>('code')
  const ready = el<HTMLButtonElement>('ready'), metrics = el('metrics')
  const bytes = (s: string) => new TextEncoder().encode(s).length
  let socket: WebSocket | undefined, seat: Seat = 'A', room = '', token = '', match = ''
  let seq = 0, cursor = 0, tick = 0, playing = false, active = false, deadline = 0
  let up = 0, down = 0, frames = 0, snapshots = 0, tps = 0, sample = 0
  let rtt: number | undefined, jitter: number | undefined, connection = ''
  let timer = 0, retry = 0, lastMessage = 0, attempt = 0
  function send(m: Request) {
    if (socket?.readyState !== WebSocket.OPEN) return
    const raw = encode(m)
    up += bytes(raw)
    socket.send(raw)
  }
  function submit() {
    if (playing && socket && socket.bufferedAmount > 16384) {
      socket.close()
      disconnected(socket)
      return
    }
    if (playing) send({ type: 'input', match, seq: ++seq, tick, input: outgoing(seat, h.consume()) })
  }
  function dialog(message: string) {
    status.textContent = message
    if (!lobby.open) lobby.showModal()
  }
  function reset() {
    const old = socket
    socket = undefined
    old?.close()
    clearInterval(timer)
    clearTimeout(retry)
    playing = false
    match = room = token = password.value = ''
    deadline = 0
    ready.hidden = el('network').hidden = true
    el('entry').hidden = false
    h.clear()
  }
  function exit() {
    reset()
    lobby.close()
    active = false
    document.body.classList.remove('linked')
    h.leave()
  }
  function show(m: Update) {
    const fresh = match !== m.match
    if (fresh) {
      match = m.match
      seq = cursor = tick = 0
    }
    if (m.world.tick < tick) return
    snapshots++
    tick = m.world.tick
    tps = m.tps
    seq = Math.max(seq, m.ack)
    const unseen = m.events.filter(e => e.id > cursor)
    cursor = Math.max(cursor, m.cursor)
    const { world, events } = localView(seat, { ...m, events: unseen })
    playing = m.phase === 'play'
    h.apply(world, events, fresh, playing)
    connection = m.connected.length < 2 ? '對手離線' : '已連線'
    el('network').hidden = !playing
    if (playing) {
      lobby.close()
      return
    }
    ready.hidden = !!m.forfeit
    ready.disabled = m.ready.includes(seat)
    ready.textContent = ready.disabled ? '已準備' : m.phase === 'end' ? '同意再戰' : '準備'
    const result = world.result
    const end = m.forfeit ? (seat === m.forfeit ? '落敗' : '勝利') + ' · 斷線棄權' :
      result ? (result.winner === 'A' ? '勝利' : result.winner ? '落敗' : '平手') + ' · ' +
        ({ out:'去程鏢', back:'回程鏢', slash:'揮砍', kick:'踢落', fall:'墜落', collapse:'塌陷', time:'時間到', double:'同刻淘汰' })[result.reason] : ''
    dialog('房號 ' + room + ' · 你是 ' + seat + '（青方）\n' +
      (end ? end + '\n' : '') + (m.forfeit ? '請返回單機重新建房' :
        m.connected.length < 2 ? '等待對手加入' : '準備 ' + m.ready.length + ' / 2'))
  }
  function connect(join: boolean) {
    const url = new URL('./socket', location.href)
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const ws = socket = new WebSocket(url)
    attempt = performance.now()
    el('entry').hidden = true
    ready.hidden = true
    dialog(token ? '連線中斷，嘗試回到原席…' : '連線中…')
    ws.onopen = () => {
      if (socket === ws) send({ type: 'enter', password: password.value,
        room: room || (join ? code.value.trim().toUpperCase() : undefined), token: token || undefined })
    }
    ws.onmessage = e => {
      if (socket !== ws) return
      lastMessage = performance.now()
      down += bytes(e.data)
      const m: Response & { v: number } = JSON.parse(e.data)
      if (m.v !== version) return ws.close()
      if (m.type === 'seat') {
        seat = m.seat
        room = m.room
        token = m.token
        deadline = 0
        send({ type: 'ping', at: performance.now() })
      } else if (m.type === 'pong') {
        const ms = performance.now() - m.at
        jitter = rtt === undefined ? undefined : Math.abs(ms - rtt)
        rtt = ms
      } else show(m)
    }
    ws.onclose = () => disconnected(ws)
  }
  function disconnected(ws: WebSocket) {
    if (socket !== ws) return
    socket = undefined
    playing = false
    h.clear()
    connection = '重連中'
    jitter = rtt = undefined
    ready.hidden = true
    deadline ||= performance.now() + grace
    if (token && performance.now() < deadline) {
      dialog('連線中斷，嘗試回到原席…')
      retry = window.setTimeout(() => connect(true), 850)
    } else {
      reset()
      dialog('無法入房或保席已逾時，請檢查密碼、房號與服務。')
    }
  }
  function begin(join: boolean) {
    if (!password.value || (join && !/^[a-f\d]{6}$/i.test(code.value.trim()))) {
      dialog('請填入密碼，加入時需六碼房號')
      return
    }
    el('create').blur()
    el('join').blur()
    sample = performance.now()
    up = down = frames = snapshots = 0
    rtt = jitter = undefined
    metrics.textContent = '取樣中…'
    connect(join)
    timer = window.setInterval(() => {
      const now = performance.now()
      if (socket && now - Math.max(attempt, lastMessage) > 3500) {
        const stale = socket
        stale.close()
        disconnected(stale)
      }
      if (token && socket?.readyState === WebSocket.OPEN) send({ type: 'ping', at: now })
      const rate = (n: number) => Math.round(1000 * n / (now - sample))
      metrics.textContent = connection + ' ' + seat + ' · ' + rate(frames) + ' FPS · ' + tps + ' TPS\n' +
        'RTT ' + (rtt?.toFixed(1) ?? '—') + ' ms · 抖動 ' + (jitter?.toFixed(1) ?? '—') + ' ms\n' +
        rate(snapshots) + ' Hz · ↑' + rate(up) + ' ↓' + rate(down) + ' B/s'
      sample = now
      frames = snapshots = up = down = 0
    }, 1000)
  }
  el('online').hidden = !document.body.hasAttribute('data-online')
  el('online').onclick = () => {
    active = true
    h.enter()
    document.body.classList.add('linked')
    dialog('輸入主機顯示的臨時密碼')
  }
  el('create').onclick = () => begin(false)
  el('join').onclick = () => begin(true)
  el('exit').onclick = el('leave').onclick = exit
  lobby.oncancel = e => { e.preventDefault(); exit() }
  ready.onclick = () => send({ type: 'ready', match })
  el('meter').onclick = () => { metrics.hidden = !metrics.hidden }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && match) send({ type: 'sync', match })
  })
  let next = 0
  return {
    get active() { return active },
    get playing() { return playing },
    submit,
    frame(now: number) {
      if (!active) return
      frames++
      if (playing && now >= next) {
        submit()
        next = Math.max(now, next + 1000 / 30)
      }
    },
  }
}
