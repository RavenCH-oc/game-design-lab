import type { Command, Fighter, Input, Vec } from '../index.ts'
import { length, sub, unit, zero } from '../core/geometry.ts'
import { assign, defaults, keyName, keys, labels, loadKeys, saveKeys } from './bindings.ts'
import type { Key } from './bindings.ts'
import { aim, knob, skill, slop, stickVector, updateDrag, type Drag } from './gesture.ts'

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

export function controls(canvas: HTMLCanvasElement, self: () => Fighter, foe: () => Fighter,
  invert: (v: Vec, delta: boolean) => Vec, enabled: () => boolean) {
  const editor = keyEditor(), pressed = new Set<Key>()
  const zone = el('moveZone'), pad = el('stick'), skills = el('skills')
  const cancelZone = el('cancelZone'), wheel = el('wheel')
  const thumb = pad.querySelector('i')!, dot = wheel.querySelector('i')!
  let mouse: Vec | null = null, queued: Command | undefined, cancel = false
  let stick: { id: number, origin: Vec, radius: number } | null = null
  let vector = zero(), drag: Drag | null = null

  function movement() {
    if (stick) return vector
    const v = { x: +pressed.has('right') - +pressed.has('left'), y: +pressed.has('down') - +pressed.has('up') }
    return unit(invert(v, true))
  }
  function aimed() {
    const delta = mouse ? sub(invert(mouse, false), self().pos) : zero()
    return length(delta) > 0.02 ? unit(delta) : self().face
  }
  function direction() {
    return drag ? aim(drag, invert, movement(), sub(foe().pos, self().pos), self().face) : aimed()
  }
  function dashAim() {
    if (drag?.slot === 'dash' || pressed.has('direct')) return direction()
    const move = movement()
    return length(move) ? unit(move) : aimed()
  }
  function enqueue(kind: Command['kind'] | null, dir: Vec) {
    if (kind && !queued) queued = { kind, dir }
  }
  function drop() {
    if (drag) el(drag.slot).classList.remove('pressed')
    skills.classList.remove('aiming', 'canceling')
    drag = null
  }
  function release() {
    stick = null
    vector = zero()
    pad.classList.remove('pressed')
    pad.style.transform = ''
    thumb.style.transform = ''
  }
  function clear() {
    pressed.clear()
    queued = undefined
    mouse = null
    drop()
    release()
    cancel = true
    editor.clear()
  }
  function consume(): Input {
    const input = { move: movement(), aim: direction(), action: cancel ? undefined : queued, cancel }
    if (!cancel) queued = undefined
    cancel = false
    return input
  }
  function handle(code: string, down: boolean) {
    const key = keys.find(k => editor.bindings[k] === code)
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
      enqueue(skill(key, self().blade.phase), key === 'dash' ? dashAim() : aimed())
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
    if (e.pointerType !== 'mouse' || (e.target instanceof Element && e.target.closest('button,select'))) return
    if (editor.bind('Mouse' + e.button)) { e.preventDefault(); e.stopPropagation() }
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

  function capture(e: PointerEvent) {
    if (e.isTrusted) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    e.preventDefault()
  }
  zone.addEventListener('pointerdown', e => {
    if (!enabled() || stick || e.pointerId === drag?.id) return
    capture(e)
    // 按下時不移動，之後的位移一律相對於本指起點。
    const rect = pad.getBoundingClientRect()
    stick = { id: e.pointerId, origin: point(e), radius: rect.width * 0.32 }
    shift(pad, sub(stick.origin, center(rect)))
    pad.classList.add('pressed')
  })
  for (const slot of ['throw', 'melee', 'dash'] as const) {
    el(slot).addEventListener('pointerdown', e => {
      if (!enabled() || drag || stick?.id === e.pointerId) return
      const kind = skill(slot, self().blade.phase)
      if (!kind) return
      capture(e)
      drag = { id: e.pointerId, slot, origin: point(e), kind, delta: zero(), canceled: false }
      skills.classList.add('aiming')
      el(slot).classList.add('pressed')
      wheel.querySelector('span')!.textContent = el(slot).querySelector('span')!.textContent
      shift(dot, zero())
    })
  }
  function update(e: PointerEvent) {
    if (stick?.id === e.pointerId) {
      const delta = sub(point(e), stick.origin)
      vector = stickVector(delta, stick.radius, invert)
      shift(thumb, knob(delta, stick.radius))
    }
    if (!drag || drag.id !== e.pointerId) return
    const r = cancelZone.getBoundingClientRect()
    updateDrag(drag, point(e), { center: center(r), radius: r.width / 2 })
    skills.classList.toggle('canceling', drag.canceled)
    shift(dot, length(drag.delta) < slop ? zero() : knob(drag.delta, wheel.offsetWidth * 0.38))
  }
  window.addEventListener('pointermove', update)
  window.addEventListener('pointerup', e => {
    if (e.pointerType === 'mouse') handle('Mouse' + e.button, false)
    if (e.pointerId === stick?.id) release()
    if (e.pointerId !== drag?.id) return
    // 最後一段位移不一定有 pointermove。先以抬手座標重算方向和取消區。
    update(e)
    if (enabled() && !drag.canceled && drag.kind === skill(drag.slot, self().blade.phase)) {
      enqueue(drag.kind, direction())
    }
    drop()
  })
  function abort(e: PointerEvent) {
    // 正常放手後瀏覽器也會回報失去捕捉。此時不能清掉另一指或已送出的招式。
    if (e.pointerId === stick?.id || e.pointerId === drag?.id ||
        (e.pointerType === 'mouse' && e.type === 'pointercancel')) clear()
  }
  window.addEventListener('pointercancel', abort)
  window.addEventListener('lostpointercapture', abort)
  return {
    consume, clear, direction, dashAim, bindings: editor.bindings,
    sync() {
      if (drag && drag.kind !== skill(drag.slot, self().blade.phase)) drop()
    },
    active: () => pressed.has('direct') ? 'dash' as const : drag?.kind,
    canceled: () => !!drag?.canceled,
  }
}
