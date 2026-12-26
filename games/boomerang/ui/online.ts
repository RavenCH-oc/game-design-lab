import { getMap, isMapId, mapIds, type MapId } from '../core/maps.ts'
import { actorIds, actors, colors, isActor, levels, seatIds, type ActorId, type Cast, type Level } from '../roster.ts'
import type { Event, Input, Move, Seat, Snapshot } from '../index.ts'
import { Presentation } from './presentation.ts'
import { Diagnostics } from './diagnostics.ts'
import { Exchange } from './exchange.ts'
import { connectionReport } from './connection-report.ts'
import { modes, defaultMode, type Mode, encode, grace, leaveCode, roomClosedCode, type Setup, version, type Request, type Response, type Update } from '../protocol.ts'
import { el, onTap } from './input.ts'
import { localView, outgoing, relativeSeat, verdict } from './perspective.ts'
import { actorImages } from './deck.ts'
import { LobbyActions, type LobbyAction } from './lobby-actions.ts'

type Hooks = {
  onset: () => number | undefined, enter: () => void, leave: () => void, clear: () => void, consume: () => Input,
  current: () => { actor: ActorId, mapId: MapId, level: Level, royale: boolean, classic: boolean }
  apply: (world: Snapshot, events: Event[], fresh: boolean, playing: boolean, cast: Cast) => void
}
export function online(h: Hooks) {
  const lobby = el<HTMLDialogElement>('lobby'), status = el('connection')
  const password = el<HTMLInputElement>('password'), code = el<HTMLInputElement>('code')
  const ready = el<HTMLButtonElement>('ready'), metrics = el('metrics')
  const choices = el('choices'), report = el('report'), original = el<HTMLButtonElement>('original')
  const actions = new LobbyActions()
  let wake = 0
  const select = el<HTMLSelectElement>('syncMode'), map = el<HTMLSelectElement>('netMap')
  const role = el<HTMLSelectElement>('netActor'), party = el<HTMLSelectElement>('party')
  const netLevel = el<HTMLSelectElement>('netLevel')
  for (const [key, name] of Object.entries(levels)) netLevel.add(new Option(name,key))
  function partySetup() {
    el('netLevelRow').hidden = party.value === '2' || party.value === '4-4'
  }
  party.onchange = partySetup
  for (const id of mapIds) map.add(new Option(getMap(id).name, id))
  for (const id of actorIds) role.add(new Option(actors[id].name, id))
  let graceMs = grace, watching = false, rejoining = false
  const guests = el('guests'), numbers = el<HTMLDetailsElement>('numbersPanel')
  for (const [id,name] of Object.entries(modes)) select.add(new Option(id+' · '+name,id))
  // 只在帶參數的實驗頁保留斷流前的最後樣本，普通入口保持原版 D+。
  const holdOnGap = new URLSearchParams(location.search).get('hold') === '1'
  const screen = new Presentation(holdOnGap)
  let revision = 0, mode: Mode = defaultMode, stats = new Diagnostics(mode)
  let exchange: Exchange | undefined
  function suspend() {
    screen.reset()
    stats.pause(performance.now())
  }
  const bytes = (s: string) => new TextEncoder().encode(s).length
  let socket: WebSocket | undefined, seat: Seat = 'A', room = '', token = '', match = ''
  let seq = 0, cursor = 0, tick = 0, playing = false, active = false, deadline = 0
  let up = 0, down = 0, frames = 0, snapshots = 0, tps = 0, sample = 0
  let rtt: number | undefined, jitter: number | undefined, connection = ''
  let timer = 0, retry = 0, lastMessage = 0, attempt = 0
  let lastVerdict = ''
  let readings: { fps: number, hz: number, out: number, incoming: number } | undefined
  function resetMeter(now: number, incoming = 0) {
    sample = now
    down = incoming
    frames = snapshots = up = 0
    readings = undefined
    jitter = rtt = undefined
    metrics.textContent = '取樣中…'
  }
  function refreshMeter() {
    if (!readings) return
    const { fps, hz, out, incoming } = readings
    const latency = rtt?.toFixed(1) ?? '—', variation = jitter?.toFixed(1) ?? '—'
    const rates = fps + ' FPS · ' + tps + ' TPS'
    const traffic = '↑' + out + ' ↓' + incoming + ' B/s'
    const compact = document.body.matches('.voyage.touch')
    const right = compact && !document.body.classList.contains('bottomControls')
    const lines = !compact ? [
      '模式 ' + mode + ' · ' + connection + ' ' + seat + ' · ' + rates,
      'RTT ' + latency + ' ms · 抖動 ' + variation + ' ms',hz + ' Hz · ' + traffic,
    ] : right ? [
      seat + ' ' + connection + ' · ' + hz + ' Hz',rates,
      'RTT ' + latency + ' 抖動 ' + variation + ' ms',traffic,
    ] : [
      seat + ' ' + connection + ' · ' + rates + ' · ' + hz + ' Hz',
      'RTT ' + latency + ' 抖動 ' + variation + ' ms · ' + traffic,
    ]
    metrics.textContent = lines.join('\n')
  }
  window.addEventListener('resize', () => { if (active) requestAnimationFrame(refreshMeter) })
  function send(m: Request) {
    if (socket?.readyState !== WebSocket.OPEN) return
    if (m.type === 'enter') actions.enter(performance.now())
    if ((m.type === 'sync' || m.type === 'ping') && !actions.optional(performance.now())) return
    const raw = encode(m)
    up += bytes(raw)
    if (playing && !document.hidden) stats.bytes(bytes(raw),0)
    socket.send(raw)
  }
  function clearActions() {
    clearTimeout(wake)
    actions.reset()
  }
  function flush() {
    clearTimeout(wake)
    if (socket?.readyState !== WebSocket.OPEN || playing || choices.hidden) return
    const delay = actions.flush(performance.now(),send)
    if (delay !== undefined) wake = window.setTimeout(flush,delay)
  }
  function lockChoices() {
    select.disabled = original.disabled = seat !== 'A' || !!actions.choice('select')
    map.disabled = seat !== 'A' || !!actions.choice('map')
    role.disabled = !!actions.choice('actor')
    if (actions.busy) {
      ready.disabled = true
      ready.textContent = '同步中…'
    }
  }
  function propose(action: LobbyAction) {
    if (playing || choices.hidden || socket?.readyState !== WebSocket.OPEN) return
    actions.queue(action)
    lockChoices()
    flush()
  }
  function submit() {
    if (playing && socket && socket.bufferedAmount > 16384) {
      socket.close()
      disconnected(socket)
      return
    }
    if (!playing || watching || socket?.readyState !== WebSocket.OPEN) return
    const input = h.consume(), at = performance.now()
    seq++
    if (!document.hidden) {
      stats.sent(input,at,h.onset())
      screen.sent(seq,input,at)
      stats.adjust(screen.correction)
    }
    send({ type: 'input', match, seq, tick, input: outgoing(seat,input) })
  }
  function dialog(message: string, title = '連線對戰') {
    el('lobbyTitle').textContent = title
    status.textContent = message
    if (!lobby.open) lobby.showModal()
  }
  function reset(leaving = false) {
    const old = socket
    socket = undefined
    if (leaving && old?.readyState === WebSocket.OPEN) old.close(leaveCode)
    else old?.close()
    clearInterval(timer)
    clearTimeout(retry)
    clearActions()
    playing = false
    readings = undefined
    exchange = undefined
    match = room = token = password.value = code.value = lastVerdict = ''
    deadline = 0
    suspend()
    graceMs = grace
    watching = false
    rejoining = false
    choices.hidden = guests.hidden = report.hidden = numbers.hidden = true
    numbers.open = false
    report.textContent = ''
    ready.hidden = el('network').hidden = true
    el('entry').hidden = false
    h.clear()
  }
  function exit() {
    if (match) send({ type: 'leave', match })
    reset(true)
    lobby.close()
    active = false
    document.body.classList.remove('linked')
    h.leave()
  }
  function show(m: Update, size: number) {
    const now = performance.now()
    const fresh = match !== m.match
    if (fresh) {
      lastVerdict = ''
      resetMeter(now,size)
      match = m.match
      seq = cursor = tick = 0
      screen.reset()
      stats = new Diagnostics(m.mode)
      exchange = m.phase==='play' && !h.current().classic ? new Exchange() : undefined
      report.textContent = ''
      numbers.open = false
    }
    if (m.world.tick < tick) return
    graceMs = m.graceMs
    mode = m.mode
    revision = m.revision
    if (actions.busy) {
      actions.receive(m,seat)
      if (!actions.busy) clearTimeout(wake)
    }
    if (m.phase !== 'play') {
      select.value = actions.choice('select')?.mode ?? mode
      original.hidden = seat !== 'A'
      map.value = actions.choice('map')?.mapId ?? m.setup.mapId
      role.value = actions.choice('actor')?.actor ?? m.cast[seat]
      guests.replaceChildren(...seatIds.slice(0, m.setup.seats).map((id, i) => {
        const row = document.createElement('span')
        const status = i >= m.setup.humans ? levels[m.setup.level] + ' AI' :
          m.departed.includes(id) ? '已離席' : !m.connected.includes(id) ? '等待中' : m.ready.includes(id) ? '已準備' : '未準備'
        const who = id + ' · ' + actors[m.cast[id]].name
        if (h.current().classic) row.textContent = who + (seat === id ? '（你）' : '') + '　' + status
        else {
          const img = new Image(), name = document.createElement('b'), detail = document.createElement('small')
          img.src = actorImages[m.cast[id]]
          img.alt = ''
          name.textContent = who
          detail.textContent = (seat === id ? '你 · ' : '') + status
          row.style.setProperty('--tone', colors[relativeSeat(seat,id)])
          if (i < m.setup.humans && !m.connected.includes(id)) row.className = 'away'
          if (m.ready.includes(id)) row.className = 'confirmed'
          row.append(img,name,detail)
        }
        return row
      }))
    }
    if (fresh || el('meter').dataset.mode !== mode) {
      el('meter').dataset.mode = mode
      el('meter').textContent = mode + (holdOnGap && mode === 'D+' ? ' 實驗' : ' HUD')
    }
    snapshots++
    tick = m.world.tick
    tps = m.tps
    seq = Math.max(seq, m.ack)
    const unseen = m.events.filter(e => e.id > cursor)
    cursor = Math.max(cursor, m.cursor)
    const { world, cast, events } = localView(seat, { ...m, events: unseen })
    const finished = m.phase === 'end' && !fresh && !report.textContent
    if (document.hidden) exchange?.gap()
    else exchange?.receive(events,tick,now)
    playing = m.phase === 'play'
    watching = !!world.players[0].dead
    guests.hidden = playing
    const closed = !!m.forfeit || !!m.departed.length
    choices.hidden = playing || closed
    if (playing && !document.hidden) {
      const error = screen.receive(mode,world,events,m.ack,now)
      stats.packet(tick,now,m.elapsed,error)
      stats.adjust(screen.correction)
      stats.bytes(0,size)
    } else {
      suspend()
      if (finished) connectionReport(report,stats.summary(now),exchange)
    }
    report.hidden = numbers.hidden = playing || !report.textContent
    // 同局重接也捨棄先前的跟看、岸邊彈回與短暫粒子，保留該局診斷與輸入序號。
    h.apply(world, events, fresh || rejoining, playing, cast)
    rejoining = false
    connection = m.connected.length < m.setup.humans ? '有人離線' : '已連線'
    el('network').hidden = !playing
    if (playing) {
      lobby.close()
      return
    }
    ready.hidden = closed
    ready.disabled = m.ready.includes(seat)
    ready.textContent = (ready.disabled ? '已準備' : m.phase === 'end' ? '同意再戰' : '準備') + ' · ' + mode
    lockChoices()
    const end = lastVerdict = verdict(seat,m)
    const again = !ready.disabled && actions.needsConfirmation(match,revision)
    dialog('房號 ' + room + ' · 你是 ' + seat + '（青方）\n' +
      (end ? end + '\n' : '') + (closed ? '有人離席，請重新建房' :
        m.connected.length < m.setup.humans ? (end ? '等待原席重連 ' : '等待加入 ') + m.connected.length + ' / ' + m.setup.humans :
          '準備 ' + m.ready.length + ' / ' + m.setup.humans + (again ? ' · 設定已改，請再準備' : '')),
      (m.setup.seats === 4 ? '四人混戰' : '雙人對戰') + (end ? ' · 結算' : ''))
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
      const { actor, mapId } = h.current()
      const level = netLevel.value as Level
      const setup: Setup = { mapId, level, seats: party.value === '2' ? 2 : 4,
        humans: Number(party.value.slice(-1)) as Setup['humans'] }
      if (socket === ws) send({ type: 'enter', password: password.value,
        room: room || (join ? code.value.trim().toUpperCase() : undefined), token: token || undefined,
        actor: token ? undefined : actor, setup: join || room ? undefined : setup })
    }
    ws.onmessage = e => {
      if (socket !== ws) return
      lastMessage = performance.now()
      down += bytes(e.data)
      const m: Response & { v: number } = JSON.parse(e.data)
      if (m.v !== version) {
        reset()
        dialog('連線版本不同，請重新整理兩端後再入房。')
        return
      }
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
        if (playing && !document.hidden) stats.pong(ms,jitter)
        if (playing && !document.hidden) stats.bytes(0,bytes(e.data))
      } else show(m,bytes(e.data))
    }
    ws.onclose = event => {
      if (socket !== ws) return
      if (event.code === roomClosedCode) {
        // 對手離場或房間過期後仍能看上局結果。清掉入場資料，不對已釋放的房間重試。
        const end = lastVerdict, summary = Array.from(report.childNodes)
        reset()
        if (end && summary.length) {
          report.replaceChildren(...summary)
          report.hidden = numbers.hidden = false
        }
        dialog((end ? '上局' + end + '\n' : '') + '房間已關閉或原席已釋放，請重新建房或加入。')
      } else disconnected(ws)
    }
  }
  function disconnected(ws: WebSocket) {
    if (socket !== ws) return
    clearActions()
    if (playing) exchange?.gap()
    socket = undefined
    playing = false
    h.clear()
    suspend()
    choices.hidden = guests.hidden = true
    connection = '重連中'
    jitter = rtt = undefined
    ready.hidden = true
    deadline ||= performance.now() + graceMs
    if (token && performance.now() < deadline) {
      rejoining = true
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
    numbers.hidden = report.hidden = true
    numbers.open = false
    report.textContent = ''
    resetMeter(performance.now())
    connect(join)
    timer = window.setInterval(() => {
      const now = performance.now()
      if (socket && now - Math.max(attempt, lastMessage) > 3500) {
        const stale = socket
        stale.close()
        disconnected(stale)
      }
      if (token && socket?.readyState === WebSocket.OPEN) send({ type: 'ping', at: now })
      // 局號剛換時，不能把候場算入當局或把幾毫秒的流量外推成一秒。
      if (now-sample < 500) return
      const rate = (n: number) => Math.round(1000 * n / (now - sample))
      readings = { fps:rate(frames), hz:rate(snapshots), out:rate(up), incoming:rate(down) }
      refreshMeter()
      sample = now
      frames = snapshots = up = down = 0
    }, 1000)
  }
  el('online').hidden = !document.body.hasAttribute('data-online')
  el('online').onclick = () => {
    active = true
    h.enter()
    document.body.classList.add('linked')
    const { actor, mapId, level, royale, classic } = h.current()
    el<HTMLImageElement>('hostAvatar').src = actorImages[actor]
    el('hostName').textContent = actors[actor].name + ' · ' + actors[actor].title
    party.value = royale ? '4-4' : '2'
    party.disabled = classic
    netLevel.value = royale ? level : 'easy'
    partySetup()
    el('roomPlan').textContent = '開房地圖 · ' + getMap(mapId).name
    dialog('輸入主機顯示的臨時密碼')
  }
  el('create').onclick = () => begin(false)
  el('join').onclick = () => begin(true)
  el('exit').onclick = exit
  onTap(el('leave'),exit)
  lobby.oncancel = e => { e.preventDefault(); exit() }
  function choose(value: Mode) {
    if (seat !== 'A' || playing || value === mode) return
    propose({ type: 'select', match, mode: value })
  }
  select.onchange = () => choose(select.value as Mode)
  map.onchange = () => {
    if (seat !== 'A' || playing || !isMapId(map.value)) return
    propose({ type: 'map', match, mapId: map.value })
  }
  role.onchange = () => {
    if (playing || !isActor(role.value)) return
    propose({ type: 'actor', match, actor: role.value })
  }
  original.onclick = () => choose('A')
  ready.onclick = () => propose({ type: 'ready', match, revision })
  const meter = el('meter')
  function toggleMeter() {
    metrics.hidden = !metrics.hidden
    meter.setAttribute('aria-expanded', String(!metrics.hidden))
  }
  onTap(meter,toggleMeter)
  document.addEventListener('visibilitychange', () => {
    if (playing && document.hidden) exchange?.gap()
    suspend()
    jitter = rtt = undefined
    if (!document.hidden && match) send({ type: 'sync', match })
  })
  if (holdOnGap) window.addEventListener('blur', suspend)
  let next = 0
  return {
    get active() { return active },
    identity(id: Seat) { return active ? relativeSeat(seat,id) : id },
    get playing() { return playing },
    get holding() { return screen.held },
    submit,
    issued(kind: Move, delay: number) {
      if (playing && !document.hidden) exchange?.sent(kind,delay,performance.now())
    },
    draw(world: Snapshot) {
      if (!playing || document.hidden) return { view:world, localTick:world.tick, predicted:false }
      const now = performance.now()
      const frame = screen.draw(now,world)
      exchange?.frame(frame.players[0],now)
      stats.frame(frame.players[0].pos,now,screen.lag,world.players[0],world.mapId)
      return { view:frame, localTick:screen.localTick, predicted:mode==='D' || mode==='D+' }
    },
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
