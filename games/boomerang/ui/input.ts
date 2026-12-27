import { canTurn, type LocalInput, launchPreview, player, type Command, type Fighter, type Input, type Move, type RecallReject, type Snapshot, type Vec } from '../index.ts'
import { dist, dot, wall, length, sub, unit, zero } from '../core/geometry.ts'
import { assign, defaults, keyName, keys, labels, loadKeys, saveKeys } from './bindings.ts'
import type { Key } from './bindings.ts'
import { aim, dashDirection, dwell, guardStick, knob, skill, slop, stickVector, updateDrag,
  type Drag, type RecentMove, type TouchSettings } from './gesture.ts'

export function el<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T
}
const point = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY })
function center(rect: DOMRect) {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}
function shift(element: HTMLElement, v: Vec) {
  element.style.transform = 'translate(' + v.x + 'px,' + v.y + 'px)'
}

// 拖放後立即點按，有些觸控裝置只送 pointerdown/up。放在同一顆按鈕上才算，
// 不重複處理隨後的合成 click。鍵盤、輔助工具及滑鼠仍可透過原生 click 啟用。
export function onTap(button: HTMLElement, run: () => void) {
  let start: PointerEvent | undefined, moved = false, lastTouch = -Infinity
  // 直式的暫停和面板關閉鍵可能佔用同一點。避免放開後合成的點擊穿透到新面板。
  button.addEventListener('touchend',e=>{ if (e.cancelable) e.preventDefault() },{passive:false})
  button.onpointerdown = e => {
    if (e.pointerType !== 'touch') { lastTouch = -Infinity; return }
    start = e
    moved = false
  }
  button.onpointermove = e => {
    if (start?.pointerId === e.pointerId && dist(point(start),point(e))>slop) moved = true
  }
  button.onpointercancel = e => { if (start?.pointerId === e.pointerId) start = undefined }
  button.onpointerup = e => {
    if (e.pointerType !== 'touch' || start?.pointerId !== e.pointerId) return
    const from = point(start)
    start = undefined
    lastTouch = performance.now()
    if (!moved && dist(from,point(e))<=slop && button.contains(document.elementFromPoint(e.clientX,e.clientY))) run()
  }
  button.onclick = e => {
    if (e.detail && performance.now()-lastTouch<600) return
    run()
  }
}

function keyEditor() {
  const bindings = loadKeys()
  let active: Key | null = null
  const message = el('keyNote')
  const buttons = keys.map(key => {
    const b = document.createElement('button')
    b.onclick = () => {
      active = key
      message.textContent = '請按新鍵，或點空白處指定滑鼠鍵。Esc 放棄。'
      render()
    }
    return b
  })
  el('bindings').replaceChildren(...buttons)
  function render() {
    keys.forEach((key, i) => {
      const b = buttons[i]!
      b.textContent = labels[key] + '　' + (key === active ? '請按鍵' : keyName(bindings[key]))
      b.setAttribute('aria-pressed', String(active === key))
    })
  }
  function finish(text = '') {
    active = null
    message.textContent = text
    render()
  }
  function save() {
    finish(saveKeys(bindings) ? '已更新按鍵配置' : '本次有效，瀏覽器無法儲存偏好。')
  }
  el('restore').onclick = () => {
    Object.assign(bindings, defaults)
    save()
  }
  render()
  return {
    bindings,
    clear: () => { if (active) finish() },
    bind(code: string) {
      if (!active) return false
      if (code === 'Escape') finish()
      else if (assign(bindings, active, code)) save()
      else message.textContent = '無法使用這個鍵，請換一個。Esc 放棄。'
      return true
    },
  }
}

export type Observers = {
  use: (source: 'touch' | 'desktop') => void
  submit: (kind: Move, delay: number) => void
  gesture: (canceled: boolean) => void
  rejected: (why: RecallReject) => void
  busy: () => void
}

// 點投和按下近戰都用這個公開候選。先選看得見的最近目標，再以面向和位置打破等距。
export function target(s: Snapshot, authority = s): Fighter {
  // 只由最新公開位置選定對象。內插造成近遠排序互換時，準星仍跟著同一席的畫面位置。
  if (s !== authority) return player(s, target(authority).id)
  if (s.players.length === 2) return player(s, 'B')
  const me = player(s, 'A')
  const cost = (p: typeof me) => {
    const delta = sub(p.pos, me.pos)
    return (wall(me.pos, delta, 0, s.mapId).time < 1 ? 100 : 0) + dist(me.pos, p.pos)
  }
  const facing = (p: typeof me) => dot(unit(sub(p.pos, me.pos)), me.face)
  return s.players.filter(p => !p.dead && p !== me)
    .sort((a, b) => cost(a) - cost(b) || facing(b) - facing(a) || a.pos.x - b.pos.x || a.pos.y - b.pos.y)[0] ?? me
}

export function controls(canvas: HTMLCanvasElement, world: () => Snapshot,
  invert: (v: Vec, delta: boolean) => Vec, enabled: () => boolean, prefs: TouchSettings, observe: Observers, urgent: () => void,
  throwAt:(v:Vec)=>Vec = v=>invert(v,false)) {
  const editor = keyEditor(), pressed = new Set<Key>()
  const zone = el('moveZone'), pad = el('stick'), skills = el('skills')
  const cancelZone = el('cancelZone'), wheel = el('wheel')
  const thumb = pad.querySelector('i')!, dot = wheel.querySelector('i')!
  const self = () => player(world(), 'A'), foe = () => target(world())
  let mouse: Vec | null = null, cancel = false, directAt = 0
  let sentSinceClear = false
  let queued: { command: Command, pressedAt: number } | undefined, buffered: Move | undefined
  let stick: { id: number, origin: Vec, radius: number, delta: Vec, guard?: Vec } | null = null
  let started: number | undefined
  let vector = zero(), drag: Drag | null = null, recent: RecentMove | undefined
  // 按下出招的手指不參與放手判定，即使中途換武器也不再送招。
  const instant = new Map<number, string>()

  function movement() {
    if (stick) return vector
    const v = { x: +pressed.has('right') - +pressed.has('left'), y: +pressed.has('down') - +pressed.has('up') }
    return unit(invert(v, true))
  }
  // 送招不傳畫面樣本，永遠使用最新權威狀態。畫面則在同一份呈現樣本上求方向。
  function aimed(p = self(), throwing=false) {
    const delta = mouse ? sub(throwing ? throwAt(mouse) : invert(mouse,false), p.pos) : zero()
    return length(delta) > 0.02 ? unit(delta) : p.face
  }
  function launch(s: Snapshot, tick: number) {
    return launchPreview(player(s,'A'), movement(), tick, s.brake, s.mapId)
  }
  function tapDash(p = self(), now = performance.now()) {
    const move = stick && length(stick.delta) < slop ? zero() : movement()
    return dashDirection(move, recent, p.face, now)
  }
  function direction(s = world(), tick = s.tick, start?: Vec, now = performance.now()) {
    const p = player(s,'A')
    if (!drag) return aimed(p,p.blade.phase==='held' && !pressed.has('direct'))
    const from = drag.kind === 'throw' ? start ?? launch(s,tick).pos : p.pos
    return aim(drag, invert, tapDash(p,now), sub(target(s,world()).pos,from), p.face)
  }
  function dashAim(s = world(), dir?: Vec) {
    if (drag?.slot === 'dash' || pressed.has('direct')) return dir ?? direction(s)
    const move = movement()
    return length(move) ? unit(move) : aimed(player(s,'A'))
  }
  function guides(s: Snapshot, localTick: number, touch: boolean, predicted: boolean) {
    const p = player(s,'A'), now = performance.now()
    const active = pressed.has('direct') ? 'dash' as const : drag?.kind
    const aiming = active === 'throw' || p.stance?.kind === 'throw'
    const start = p.blade.phase === 'held' && (aiming || !touch) ? launch(s,localTick) : undefined
    const dir = direction(s,localTick,start?.pos,now)
    // 滑鼠與點投可能因預測位置而偏離當下送招方向。另標出真正的輸入，不改寫待發招式。
    const mark = predicted && !p.stance && !p.dash && (active || (!touch && start))
    const auth = world()
    const command = mark ? (pressed.has('direct') ? aimed() : direction(auth,auth.tick,undefined,now)) : undefined
    return { active, aiming, launch:start, direction:dir, dash:dashAim(s,dir), command, localTick, predicted }
  }
  // 只接受新的按下事件，按住首投、放手和鍵盤重複都不會折返。
  let turning=false
  function requestTurn() {
    if (!canTurn(self(),world().series)) return false
    if (!cancel && !queued && !buffered) turning=true
    return true
  }
  function cancelAction() {
    turning=false
    if (queued?.command.kind === 'recall') observe.rejected('canceled')
    queued = undefined
    cancel = true
    queueMicrotask(urgent)
    pressed.delete('direct')
    drop()
  }
  function enqueue(kind: Move | null, dir: Vec, pressedAt: number) {
    if (!kind) return
    const recalling = queued?.command.kind === 'recall' ||
      (!cancel && (self().stance?.kind === 'recall' || buffered === 'recall'))
    if (recalling) {
      // 取消與動作不能同幀送出。先解除引導，逃生指令留到下一刻送一次。
      cancelAction()
      if (kind === 'recall') return
    }
    if (turning || queued || (buffered && !cancel)) {
      if (kind === 'recall') observe.rejected('occupied')
      else observe.busy()
      return
    }
    queueMicrotask(urgent)
    queued = { command: { kind, dir }, pressedAt }
    if (kind === 'recall' && stick) {
      stick.guard = stick.delta
      vector = zero()
      if (recent && length(stick.delta) >= slop) recent.at = performance.now()
      shift(thumb, zero())
    }
  }
  function drop() {
    if (drag) el(drag.slot).classList.remove('pressed')
    skills.classList.remove('aiming', 'arming', 'canceling')
    drag = null
  }
  function release() {
    if (length(vector) && recent) recent.at = performance.now()
    stick = null
    vector = zero()
    pad.classList.remove('pressed')
    pad.style.transform = ''
    thumb.style.transform = ''
  }
  function clear() {
    sentSinceClear = false
    started = undefined
    pressed.clear()
    turning=false
    queued = buffered = undefined
    recent = undefined
    mouse = null
    drop()
    release()
    for (const slot of instant.values()) el(slot).classList.remove('pressed')
    instant.clear()
    cancel = true
    queueMicrotask(urgent)
    editor.clear()
  }
  function resize() {
    // 嵌入視窗拖動時可以每幀改尺寸。只有剛送過的操作或未結束的手勢需要再取消。
    if (sentSinceClear || pressed.size || stick || drag || instant.size || queued || turning || buffered || recent) clear()
    else { mouse = null; editor.clear() }
  }
  function consume(): LocalInput {
    const action = cancel ? undefined : queued?.command
    const input:LocalInput = { move: movement(), aim: action?.dir ?? aimed(), action, cancel }
    if (turning && !cancel && !action && canTurn(self(),world().series)) input.turn=true
    turning=false
    if (action || input.turn || length(input.move!)) sentSinceClear = true
    if (cancel && queued) queueMicrotask(urgent)
    if (action && queued) {
      observe.submit(action.kind, performance.now() - queued.pressedAt)
      queued = undefined
    }
    cancel = false
    return input
  }
  function handle(code: string, down: boolean) {
    const key = keys.find(k => editor.bindings[k] === code)
    if (!key || !enabled()) return false
    if (!down) {
      if (pressed.delete(key) && key === 'direct') enqueue('dash', aimed(), directAt)
      return true
    }
    if (pressed.has(key)) return true
    observe.use('desktop')
    const resting = !length(movement())
    pressed.add(key)
    if (resting && length(movement())) started = performance.now()
    if (key === 'cancel') cancelAction()
    else if (key === 'direct') directAt = performance.now()
    else if (key === 'throw' || key === 'melee' || key === 'dash') {
      if (key==='throw' && requestTurn()) return true
      const kind=skill(key,self().blade.phase)
      enqueue(kind, key === 'dash' ? dashAim() : aimed(self(),kind==='throw'), performance.now())
    }
    return true
  }
  window.addEventListener('keydown', e => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return
    if (editor.bind(e.code)) { e.preventDefault(); return }
    if (e.target instanceof HTMLSelectElement) return
    if (handle(e.code, true)) e.preventDefault()
  })
  window.addEventListener('keyup', e => handle(e.code, false))
  window.addEventListener('pointerdown', e => {
    if (e.target instanceof Element && e.target.closest('button,select,input,label,a,summary,[role="button"]')) {
      editor.clear()
      return
    }
    if (e.pointerType !== 'mouse') return
    if (editor.bind('Mouse' + e.button)) { e.preventDefault(); e.stopPropagation() }
  }, true)
  document.addEventListener('contextmenu', e => e.preventDefault())
  // 滑鼠同時按多鍵時，只有第一鍵按下及最後一鍵放開是 down/up。
  // 中間的按放透過 pointermove 回報，button 為異動鍵，buttons 是仍按住的集合。
  const mask = [1,4,2]
  canvas.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return
    mouse = point(e)
    const bit = mask[e.button]
    if (bit && (e.buttons & bit) && handle('Mouse' + e.button,true)) e.preventDefault()
  })
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || !enabled()) return
    mouse = point(e)
    if (handle('Mouse' + e.button, true)) e.preventDefault()
  })

  function capture(e: PointerEvent) {
    if (e.isTrusted) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    e.preventDefault()
  }
  zone.addEventListener('pointerdown', e => {
    if (!enabled() || stick || e.pointerId === drag?.id || instant.has(e.pointerId)) return
    capture(e)
    observe.use(e.pointerType === 'mouse' ? 'desktop' : 'touch')
    const rect = pad.getBoundingClientRect()
    stick = { id: e.pointerId, origin: point(e), radius: Math.min(54, rect.width * 0.405), delta: zero() }
    shift(pad, sub(stick.origin, center(rect)))
    pad.classList.add('pressed')
  })
  for (const slot of ['throw', 'melee', 'dash'] as const) {
    el(slot).addEventListener('pointerdown', e => {
      if (!enabled() || drag || stick?.id === e.pointerId || instant.has(e.pointerId)) return
      if (slot==='throw' && requestTurn()) {
        capture(e)
        instant.set(e.pointerId,slot)
        observe.use(e.pointerType==='mouse'?'desktop':'touch')
        return
      }
      const kind = skill(slot, self().blade.phase)
      if (!kind) return
      const pressedAt = performance.now()
      capture(e)
      observe.use(e.pointerType === 'mouse' ? 'desktop' : 'touch')
      el(slot).classList.add('pressed')
      if (kind === 'recall' || (slot !== 'throw' && prefs[slot] === 'press')) {
        instant.set(e.pointerId, slot)
        const delta = sub(foe().pos, self().pos)
        const dir = kind === 'dash' ? tapDash() :
          kind === 'recall' || !length(delta) ? self().face : unit(delta)
        enqueue(kind, dir, pressedAt)
        return
      }
      drag = { id: e.pointerId, slot, origin: point(e), kind, delta: zero(), canceled: false, pressedAt }
      skills.classList.add('aiming')
      el('cancelLabel').textContent = '停留'
      wheel.querySelector('span')!.textContent = el(slot).querySelector('span')!.textContent
      shift(dot, zero())
    })
  }
  function refreshCancel() {
    if (!drag) return
    const progress = dwell(drag, performance.now())
    skills.classList.toggle('arming', drag.entered !== undefined)
    skills.classList.toggle('canceling', drag.canceled)
    cancelZone.style.setProperty('--hold', progress * 100 + '%')
    const label = drag.canceled ? '取消' : '停留'
    if (el('cancelLabel').textContent !== label) el('cancelLabel').textContent = label
  }
  function update(e: PointerEvent) {
    if (stick?.id === e.pointerId) {
      const delta = stick.delta = sub(point(e), stick.origin)
      if (stick.guard) stick.guard = guardStick(stick.guard, delta)
      if (!stick.guard) {
        const hadMove = length(vector) > 0, now = performance.now()
        vector = stickVector(delta, stick.radius, invert, prefs.sensitivity, hadMove)
        if (!hadMove && length(vector)) started = now
        if (length(delta) >= slop) recent = { dir: unit(vector), at: now }
        else if (hadMove && recent) recent.at = now
        shift(thumb, knob(delta, stick.radius))
      }
    }
    if (!drag || drag.id !== e.pointerId) return
    const r = cancelZone.getBoundingClientRect()
    updateDrag(drag, point(e), { center: center(r), radius: r.width / 2 }, performance.now())
    refreshCancel()
    shift(dot, length(drag.delta) < slop ? zero() : knob(drag.delta, wheel.offsetWidth * 0.38))
  }
  function releaseButtons(e: PointerEvent) {
    if (e.pointerType !== 'mouse' || !pressed.size) return
    for (const key of pressed) {
      const code = editor.bindings[key]
      if (code.startsWith('Mouse') && !(e.buttons & mask[Number(code.slice(5))]!)) handle(code,false)
    }
  }
  window.addEventListener('pointermove', e => { releaseButtons(e); update(e) })
  window.addEventListener('pointerup', e => {
    releaseButtons(e)
    if (e.pointerId === stick?.id) release()
    const held = instant.get(e.pointerId)
    if (held) {
      el(held).classList.remove('pressed')
      instant.delete(e.pointerId)
    }
    if (e.pointerId !== drag?.id) return
    // 最後一段位移不一定有 pointermove。放手時重算方向和圈內連續停留時間。
    update(e)
    if (enabled() && drag.kind === skill(drag.slot, self().blade.phase)) {
      observe.gesture(drag.canceled)
      if (!drag.canceled) enqueue(drag.kind, direction(), drag.pressedAt)
    }
    drop()
  })
  function abort(e: PointerEvent) {
    // 正常放手後瀏覽器也會回報失去捕捉。此時不能清掉另一指或已送出的招式。
    if (e.pointerId === stick?.id || e.pointerId === drag?.id || instant.has(e.pointerId) ||
        (e.pointerType === 'mouse' && e.type === 'pointercancel')) clear()
  }
  window.addEventListener('pointercancel', abort)
  window.addEventListener('lostpointercapture', abort)
  return {
    onset() {
      const at = started
      started = undefined
      return at
    },
    consume, clear, resize, guides, refreshCancel, bindings: editor.bindings,
    sync(pending?: Move) {
      buffered = pending
      if (drag && drag.kind !== skill(drag.slot, self().blade.phase)) drop()
    },
    arming: () => drag?.entered !== undefined,
    canceled: () => !!drag?.canceled,
  }
}
