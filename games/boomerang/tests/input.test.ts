import { expect, it } from 'vitest'
import { dist, length, unit, zero } from '../core/geometry.ts'
import { assign, defaults, keys, loadKeys, saveKeys, storageKey } from '../ui/bindings.ts'
import { aim, knob, skill, slop, stickVector, updateDrag, type Drag } from '../ui/gesture.ts'

function drag(): Drag {
  return { slot: 'throw', kind: 'throw', id: 3, origin: { x: 80, y: 60 }, delta: zero(), canceled: false }
}
const zone = { center: { x: 10, y: 10 }, radius: 22 }

it('遠拖只限制控制點，移入、邊界、移出與最後一次座標都可改變結果', () => {
  const d = drag()
  for (const x of [slop, 80, 95, 512, 4096]) {
    updateDrag(d, { x: 80 + x, y: 60 }, zone)
    expect(d.canceled).toBe(false)
    expect(d.delta.x).toBe(x)
    expect(length(knob(d.delta, 32))).toBe(Math.min(32, x))
  }
  updateDrag(d, zone.center, zone)
  expect(d.canceled).toBe(true)
  updateDrag(d, { x: 32, y: 10 }, zone)
  expect(d.canceled).toBe(true)
  updateDrag(d, { x: 32, y: 32 }, zone)
  expect(d.canceled).toBe(false)
  updateDrag(d, { x: 80, y: -35 }, zone)
  expect(aim(d, v => v, zero(), { x: 1, y: 1 }, zero())).toEqual({ x: 0, y: -1 })
})

it('點按和輕微抖動朝當前對手，衝刺點按先取移動、拖曳改指定', () => {
  const d = drag(), move = { x: 1, y: 0 }, face = { x: 0, y: 1 }
  updateDrag(d, { x: 77, y: 64 }, zone)
  for (const p of [{ x: -2, y: 4 }, { x: 5, y: 3 }]) {
    expect(dist(aim(d, v => v, move, p, face), unit(p))).toBeLessThan(1e-9)
  }
  expect(aim(d, v => v, move, zero(), face)).toEqual(face)
  d.slot = d.kind = 'dash'
  expect(aim(d, v => v, move, face, face)).toEqual(move)
  expect(aim(d, v => v, zero(), face, face)).toEqual(face)
  updateDrag(d, { x: 80 - slop, y: 60 }, zone)
  expect(aim(d, v => v, move, face, face)).toEqual({ x: -1, y: 0 })
})

it('移動盤起點中立，小位移有死區，速度有上限', () => {
  for (const [x, expected] of [[0, 0], [1, 0], [20, 0.5], [200, 1]] as const) {
    expect(stickVector({ x, y: 0 }, 40, v => v)).toEqual({ x: expected, y: 0 })
  }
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
