import { expect, it } from 'vitest'
import { dist, length, unit, zero } from '../core/geometry.ts'
import { assign, defaults, keys, loadKeys, saveKeys, storageKey } from '../ui/bindings.ts'
import { aim, dashDirection, dwell, dwellMs, guardStick, knob, recentMs, skill, slop, stickVector, updateDrag, type Drag } from '../ui/gesture.ts'

function drag(): Drag {
  return { slot: 'throw', kind: 'throw', id: 3, pressedAt: 0, origin: { x: 80, y: 60 }, delta: zero(), canceled: false }
}
const zone = { center: { x: 10, y: 10 }, radius: 22 }

it('八方向快甩及遠拖不取消，圈內停滿才可取消，移出或重進重新計時', () => {
  const d = drag()
  for (let i = 0; i < 8; i++) for (const r of [slop, 80, 95, 512, 4096]) {
    const x = r * Math.cos(i * Math.PI / 4), y = r * Math.sin(i * Math.PI / 4)
    updateDrag(d, { x: 80 + x, y: 60 + y }, zone, 1)
    expect(d.canceled).toBe(false)
    expect(d.delta.x).toBeCloseTo(x)
    expect(length(knob(d.delta, 32))).toBeCloseTo(Math.min(32, r))
  }
  updateDrag(d, zone.center, zone, 10)
  expect(dwell(d, 10 + dwellMs - 1)).toBeLessThan(1)
  expect(d.canceled).toBe(false)
  updateDrag(d, { x: 32, y: 10 }, zone, 10 + dwellMs)
  expect(d.canceled).toBe(true)
  updateDrag(d, { x: 32, y: 32 }, zone, 20 + dwellMs)
  expect(d.canceled).toBe(false)
  updateDrag(d, zone.center, zone, 30 + dwellMs)
  expect(d.canceled).toBe(false)
  updateDrag(d, { x: 80, y: -35 }, zone, 40 + dwellMs)
  expect(aim(d, v => v, zero(), { x: 1, y: 1 }, zero())).toEqual({ x: 0, y: -1 })
})

it('點按朝對手，點衝優先移動、短暫記憶、最後朝向，手動方向優先', () => {
  const d = drag(), move = { x: 1, y: 0 }, face = { x: 0, y: 1 }
  updateDrag(d, { x: 77, y: 64 }, zone, 1)
  for (const p of [{ x: -2, y: 4 }, { x: 5, y: 3 }]) {
    expect(dist(aim(d, v => v, move, p, face), unit(p))).toBeLessThan(1e-9)
  }
  expect(aim(d, v => v, move, zero(), face)).toEqual(face)
  const last = { dir: { x: -1, y: 0 }, at: 0 }
  expect(dashDirection(move, last, face, 3)).toEqual(move)
  expect(dashDirection(zero(), last, face, recentMs)).toEqual(last.dir)
  expect(dashDirection(zero(), last, face, recentMs + 1)).toEqual(face)
  d.slot = d.kind = 'dash'
  expect(aim(d, v => v, move, face, face)).toEqual(move)
  expect(aim(d, v => v, zero(), move, face)).toEqual(face)
  updateDrag(d, { x: 80 - slop, y: 60 }, zone, 4)
  expect(aim(d, v => v, move, face, face)).toEqual({ x: -1, y: 0 })
})

it('10 px 起步、7 px 回中，三種曲線皆單調且 54 px 達滿速', () => {
  const speed = (x: number, moving = false, sensitivity: 'low' | 'standard' | 'high' = 'standard') =>
    stickVector({ x, y: 0 }, 54, v => v, sensitivity, moving).x
  expect([0, 6, 7, 9.99].map(d => speed(d))).toEqual([0, 0, 0, 0])
  expect(speed(10)).toBeGreaterThan(0)
  expect(speed(9, true)).toBeGreaterThan(0)
  expect(speed(7, true)).toBe(0)
  expect(speed(6, true)).toBe(0)
  expect(speed(24, false, 'low')).toBeLessThan(speed(24))
  expect(speed(24, false, 'high')).toBeGreaterThan(speed(24))
  for (const s of ['low', 'standard', 'high'] as const) {
    for (let d = 10; d <= 54; d++) expect(speed(d, true, s)).toBeGreaterThan(speed(d - 1, true, s))
    expect(speed(54, true, s)).toBe(1)
    expect(speed(200, true, s)).toBe(1)
  }
})

it('召回遮掉舊偏移與漂移，回中重推、明確轉向和再推均可離開', () => {
  const old = { x: 35, y: 0 }
  expect(guardStick(old, { x: 32, y: 4 })).toEqual(old)
  expect(guardStick(old, { x: 40, y: 0 })).toEqual(old)
  const center = guardStick(old, { x: 6, y: 0 })!
  expect(center).toEqual(zero())
  expect(guardStick(center, { x: 9, y: 0 })).toEqual(center)
  for (const delta of [{ x: 50, y: 0 }, { x: 0, y: 18 }, { x: -10, y: 0 }]) {
    expect(guardStick(old, delta)).toBeUndefined()
  }
  expect(guardStick(center, { x: 10, y: 0 })).toBeUndefined()
})

it('持有狀態決定招式，飛行時不接受投擲及召回', () => {
  for (const phase of ['held', 'out', 'hover', 'back', 'down'] as const) {
    expect(skill('throw', phase)).toBe(phase === 'held' ? 'throw' : phase === 'down' ? 'recall' : null)
    expect(skill('melee', phase)).toBe(phase === 'held' ? 'slash' : 'kick')
    expect(skill('dash', phase)).toBe('dash')
  }
})

it('左 Shift 與 Q 預設、重複鍵互換、僅儲存按鍵、還原移除偏好', () => {
  const map = new Map<string, string>()
  const access = () => ({
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v) },
    removeItem: (k: string) => { map.delete(k) },
  })
  const k = loadKeys(access)
  expect([k.dash, k.direct]).toEqual(['ShiftLeft', 'KeyQ'])
  expect(assign(k, 'dash', 'KeyQ')).toBe(true)
  expect(k.direct).toBe('ShiftLeft')
  expect(assign(k, 'dash', 'Space')).toBe(true)
  expect(assign(k, 'melee', 'Mouse1')).toBe(true)
  expect(assign(k, 'dash', 'Escape')).toBe(false)
  expect(assign(k, 'dash', 'Unidentified')).toBe(false)
  expect(k.dash).toBe('Space')
  expect(saveKeys(Object.assign({}, k, { extra: 1 }), access)).toBe(true)
  expect([...map.keys()]).toEqual([storageKey])
  expect(Object.keys(JSON.parse(map.get(storageKey)!))).toEqual(keys)
  expect(loadKeys(access)).toEqual(k)
  expect(saveKeys({ ...defaults }, access)).toBe(true)
  expect(map.size).toBe(0)
  expect(loadKeys(access)).toEqual(defaults)
})

it('損壞、欄位錯誤、重複鍵、讀寫受限都不阻斷本次操作', () => {
  const fail = () => { throw Error('不可存取') }
  for (const raw of ['{', 'null', '[]', '{}', JSON.stringify({ ...defaults, up: 1 }),
    JSON.stringify({ ...defaults, dash: 'KeyW' }), JSON.stringify({ ...defaults, dash: '__proto__' }),
    JSON.stringify({ ...defaults, other: 1 }), JSON.stringify({ ...defaults, up: undefined, other: 'KeyA' })]) {
    expect(loadKeys(() => ({ getItem: () => raw, setItem: fail, removeItem: fail }))).toEqual(defaults)
  }
  const disabled = () => ({ getItem: fail, setItem: fail, removeItem: fail })
  for (const access of [fail, disabled]) {
    const k = loadKeys(access)
    expect(k).toEqual(defaults)
    expect(saveKeys(k, access)).toBe(false)
    expect(assign(k, 'dash', 'KeyE')).toBe(true)
    expect(saveKeys(k, access)).toBe(false)
    expect(k.dash).toBe('KeyE')
    expect(defaults.dash).toBe('ShiftLeft')
  }
})
