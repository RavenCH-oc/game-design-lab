import type { Command, Fighter, Input, Move, Vec } from '../index.ts'
import { length, scale, sub, unit, zero } from '../core/geometry.ts'

export function el<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T
}
type Slot = 'throw' | 'melee' | 'dash'
type Key = 'up' | 'left' | 'down' | 'right' | Slot | 'direct' | 'cancel'
const labels: Record<Key, string> = { up: '上', left: '左', down: '下', right: '右',
  throw: '投擲', melee: '近戰', dash: '衝刺', direct: '指定衝刺', cancel: '取消' }
const defaults: Record<Key, string> = { up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD',
  throw: 'Mouse0', melee: 'Mouse2', dash: 'Space', direct: 'KeyQ', cancel: 'Escape' }
const keys = Object.keys(defaults) as Key[]
const point = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY })
function name(code: string) {
  return code.replace('Key', '').replace('Mouse0', '左鍵').replace('Mouse2', '右鍵').replace('Mouse1', '中鍵')
}

function moveType(slot: Slot, p: Fighter): Move {
  if (slot === 'dash') return 'dash'
  if (slot === 'throw') return p.blade.phase === 'held' ? 'throw' : 'recall'
  return p.blade.phase === 'held' ? 'slash' : 'kick'
}

export function controls(canvas: HTMLCanvasElement, self: () => Fighter, foe: () => Fighter,
  invert: (v: Vec, delta: boolean) => Vec, enabled: () => boolean) {
  const bindings = { ...defaults }, pressed = new Set<Key>()
  let binding: Key | null = null, mouse: Vec | null = null
  let stick: number | null = null, vector = zero(), queued: Command | undefined
  let drag: { id: number, slot: Slot, kind: Move, start: Vec, delta: Vec, canceled: boolean } | null = null
  let cancel = false
  const pad = el('stick'), knob = pad.querySelector('i')!
  function movement() {
    if (stick !== null) return vector
    return unit({ x: +pressed.has('right') - +pressed.has('left'), y: +pressed.has('down') - +pressed.has('up') })
  }
  function aimed() {
    const delta = mouse ? sub(invert(mouse, false), self().pos) : zero()
    return length(delta) > 0.02 ? unit(delta) : self().face
  }
  function auto(slot: Slot) {
    const v = slot === 'dash' && length(movement()) ? movement() : sub(foe().pos, self().pos)
    return length(v) ? unit(v) : self().face
  }
  function direction() {
    if (drag) return length(drag.delta) >= 10 ? unit(invert(drag.delta, true)) : auto(drag.slot)
    return aimed()
  }
  function dashAim() {
    if (drag?.slot === 'dash' || pressed.has('direct')) return direction()
    return length(movement()) ? unit(movement()) : aimed()
  }
  function enqueue(kind: Move, dir: Vec) {
    if (!queued) queued = { kind, dir }
  }
  function drop() {
    if (drag) el(drag.slot).classList.remove('dragging', 'cancel')
    drag = null
  }
  function release() {
    stick = null
    vector = zero()
    knob.style.transform = ''
  }
  function clear() {
    pressed.clear()
    queued = undefined
    mouse = null
    drop()
    release()
    cancel = true
    binding = null
    renderKeys()
  }
  function consume(): Input {
    const input = { move: movement(), aim: direction(), action: cancel ? undefined : queued, cancel }
    if (!cancel) queued = undefined
    cancel = false
    return input
  }
  function renderKeys() {
    const buttons = keys.map(key => {
      const b = document.createElement('button')
      b.textContent = labels[key] + '　' + (key === binding ? '請按鍵' : name(bindings[key]))
      b.onclick = () => { binding = key; renderKeys() }
      return b
    })
    el('bindings').replaceChildren(...buttons)
  }
  renderKeys()
  function bind(code: string) {
    if (binding && code !== 'Escape') {
      const other = keys.find(k => bindings[k] === code)
      if (other) bindings[other] = bindings[binding]
      bindings[binding] = code
    }
    binding = null
    renderKeys()
  }
  function handle(code: string, down: boolean) {
    const key = keys.find(k => bindings[k] === code)
    if (!key || !enabled()) return false
    if (!down) {
      if (pressed.delete(key) && key === 'direct') enqueue('dash', aimed())
      return true
    }
    if (pressed.has(key)) return true
    pressed.add(key)
    if (key === 'cancel') {
      queued = undefined
      cancel = true
      pressed.delete('direct')
      drop()
    } else if (key === 'throw' || key === 'melee' || key === 'dash') {
      enqueue(moveType(key, self()), key === 'dash' ? dashAim() : aimed())
    }
    return true
  }
  window.addEventListener('keydown', e => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return
    if (binding && !e.repeat) { e.preventDefault(); bind(e.code); return }
    if (e.target instanceof HTMLSelectElement) return
    if (handle(e.code, true)) e.preventDefault()
  })
  window.addEventListener('keyup', e => handle(e.code, false))
  window.addEventListener('pointerdown', e => {
    if (!binding || e.pointerType !== 'mouse') return
    e.preventDefault()
    e.stopPropagation()
    bind('Mouse' + e.button)
  }, true)
  document.addEventListener('contextmenu', e => e.preventDefault())
  canvas.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse') mouse = point(e)
  })
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || !enabled()) return
    mouse = point(e)
    if (handle('Mouse' + e.button, true)) e.preventDefault()
  })
  function joystick(e: PointerEvent) {
    const r = pad.getBoundingClientRect()
    const d = sub(point(e), { x: r.left + r.width / 2, y: r.top + r.height / 2 })
    const k = Math.min(1, length(d) / (r.width * 0.32))
    const shift = scale(unit(d), k * r.width * 0.26)
    vector = k < 0.13 ? zero() : scale(unit(invert(d, true)), k)
    knob.style.transform = 'translate(' + shift.x + 'px,' + shift.y + 'px)'
  }
  function capture(e: PointerEvent) {
    if (e.isTrusted) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    e.preventDefault()
  }
  pad.addEventListener('pointerdown', e => {
    if (!enabled() || stick !== null || e.pointerId === drag?.id) return
    capture(e)
    stick = e.pointerId
    joystick(e)
  })
  for (const slot of ['throw', 'melee', 'dash'] as const) {
    el(slot).addEventListener('pointerdown', e => {
      if (!enabled() || drag || stick === e.pointerId) return
      capture(e)
      drag = { id: e.pointerId, slot, start: point(e), kind: moveType(slot, self()), delta: zero(), canceled: false }
      el(slot).classList.add('dragging')
    })
  }
  function update(e: PointerEvent) {
    if (e.pointerId === stick) joystick(e)
    if (!drag || drag.id !== e.pointerId) return
    drag.delta = sub(point(e), drag.start)
    drag.canceled = length(drag.delta) > 80
    el(drag.slot).classList.toggle('cancel', drag.canceled)
  }
  window.addEventListener('pointermove', update)
  window.addEventListener('pointerup', e => {
    if (e.pointerType === 'mouse') handle('Mouse' + e.button, false)
    if (e.pointerId === stick) release()
    if (e.pointerId !== drag?.id) return
    update(e)
    if (!drag.canceled) enqueue(drag.kind, direction())
    drop()
  })
  function abort(e: PointerEvent) {
    if (e.pointerId === stick) release()
    if (e.pointerId === drag?.id) drop()
    if (e.pointerType === 'mouse' && e.type === 'pointercancel') pressed.clear()
  }
  window.addEventListener('pointercancel', abort)
  window.addEventListener('lostpointercapture', abort)
  return { consume, clear, direction, dashAim, bindings, name,
    manual: () => pressed.has('direct') || drag?.slot === 'dash',
    canceled: () => !!drag?.canceled }
}
