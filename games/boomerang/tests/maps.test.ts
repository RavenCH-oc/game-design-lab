import { expect, it } from 'vitest'
import { arenaVersion, settings as c, type Start } from '../core/config.ts'
import { createState, recordReplay, replay, snapshot, step } from '../core/engine.ts'
import { add, bounds, crossesVoid, dist, ground, landing, launchPreview, preview, scale, slide, sub, unit, wall } from '../core/geometry.ts'
import { getMap, isMapId, mapIds, type MapId } from '../core/maps.ts'
import { canPickUp, canStand, nearestStand, recoveryPath } from '../core/recovery.ts'
import type { Frame, Replay, State, Vec } from '../core/types.ts'

const left = { x: -1, y: 0 }, right = { x: 1, y: 0 }
const shot = { A: { action: { kind: 'throw', dir: right } } }

it('版本化碰撞資料逐層唯讀，舊預設不增欄位，拒絕未知地圖和席位', () => {
  expect(getMap()).toBe(getMap('island-3'))
  expect(snapshot(createState(42))).not.toHaveProperty('mapId')
  expect(new Set(mapIds).size).toBe(mapIds.length)
  for (const id of mapIds) {
    const shape = getMap(id)
    expect(isMapId(id)).toBe(true)
    for (const node of [shape, shape.holes, shape.pillars, ...shape.holes, ...shape.pillars]) {
      expect(Object.isFrozen(node)).toBe(true)
    }
    expect(snapshot(createState(42, 'duel', 'C150', id)).mapId).toBe(id)
  }
  for (const bad of ['constructor', 'harbor-2', '__proto__', null, ['harbor-1']]) {
    expect(isMapId(bad)).toBe(false)
    expect(() => createState(42, 'duel', 'C150', bad as MapId)).toThrow()
  }
  expect(() => createState(42, 'duel', 'C150', undefined, 3 as 4)).toThrow()
  expect(() => createState(42, 'throw', 'C150', 'aurora-1', 4)).toThrow()
  const newest = recordReplay(createState(42, 'duel', 'C150', 'harbor-1'), [])
  for (const change of [{ seats: 3 }, { seats: undefined }, { mapId: undefined }, { mapId: 'harbor-2' },
    { version: 'island-3' }, { version: 'island-2' }, { version: 'arena-2' }, { brake: undefined }]) {
    expect(() => replay({ ...newest, ...change } as Replay)).toThrow()
  }
})

it('以同一組操作穿過原圖坑口、淺坑與無坑場，交錯結算不污染房間', () => {
  const matches = mapIds.map(id => ({ id, state: createState(42, 'dash', 'C150', id), frames: [] as Frame[] }))
  for (let t = 0; t < 22; t++) {
    for (const match of matches) {
      if (match.state.result) continue
      const next = step(match.state, { A: { move: right } })
      match.state = next.state
      match.frames.push(next.frame)
    }
  }
  for (const { id, state, frames } of matches) {
    const record = recordReplay(state, frames)
    expect(record).toMatchObject({ version: arenaVersion, mapId: id, seats: 2, brake: 'C150' })
    expect(replay(JSON.parse(JSON.stringify(record))).state).toEqual(state)
    if (id === 'island-3' || id === 'kiln-1') expect(state.result?.reason).toBe('fall')
    else expect(state.result).toBeNull()
  }
  expect(matches[0]!.state.tick).toBeLessThan(matches.find(m => m.id === 'kiln-1')!.state.tick)
  expect(ground({ x: 0, y: 3 }, bounds(0))).toBe(false)
})

it('中線射線依所在地圖決定第一柱，格擋、近戰及穿坑判定不會回用原圖', () => {
  for (const id of mapIds) {
    let s = createState(7, 'duel', 'C150', id)
    const p = s.players[0], delta = scale(right, c.range)
    const hit = wall(p.pos, delta, c.blade, id)
    const blocked = id !== 'grove-1' && id !== 'aurora-1'
    expect(hit.time <= 1).toBe(blocked)
    for (let t = 0; t < c.windup + c.outgoing; t++) s = step(s, t ? {} : shot).state
    const blade = s.players[0].blade
    expect(blade.phase).toBe(blocked ? 'down' : 'hover')
    expect(dist(blade.pos, add(p.pos, delta, Math.min(hit.time, 1)))).toBeLessThan(1e-8)
    expect(crossesVoid({ x: -1.2, y: 3 }, { x: 1.2, y: 3 }, bounds(0), id)).toBe(getMap(id).holes.length > 0)
  }
  const open = createState(8, 'duel', 'C150', 'aurora-1')
  open.players[0].pos = { x: -3.96, y: 0 }
  open.players[1].pos = { x: -2.94, y: 0 }
  expect(step(open, { A: { action: { kind: 'slash', dir: right } } }).state.result?.winner).toBe('A')
  open.players[1].pos.x = -2
  open.players[1].blade = { phase: 'out', age: 1, pos: { x: -2.8, y: 0 }, dir: left }
  expect(step(open, { A: { action: { kind: 'slash', dir: right } } }).events).toContainEqual({ type: 'parry', id: 'A' })
})

it.each(mapIds)('%s 的局前起點、半轉對稱、滑柱、出手預覽和 0.30 m 岸距一致', id => {
  const shape = getMap(id)
  for (const start of Object.keys(c.starts) as Start[]) {
    const s = createState(1, start, 'C150', id)
    for (const p of s.players) expect(canStand(p.pos, bounds(0), id)).toBe(true)
  }
  for (const h of shape.holes) {
    expect(shape.holes).toContainEqual({ left: -h.right, right: -h.left, top: -h.bottom, bottom: -h.top })
    expect(ground({ x: h.left, y: (h.top + h.bottom) / 2 }, bounds(0), id)).toBe(true)
  }
  for (const p of shape.pillars) {
    expect(shape.pillars.some(q => dist(q, scale(p, -1)) < 1e-9)).toBe(true)
    const normal = unit(scale(p, -1)), tangent = { x: normal.y, y: -normal.x }
    const from = add(p, normal, c.pillar + c.radius + 0.25)
    const move = unit(add(scale(normal, -1), tangent, 0.42))
    const path = slide(from, move, id)
    expect(path.length).toBe(2)
    for (const end of path) expect(dist(end, p)).toBeGreaterThanOrEqual(c.pillar + c.radius - 1e-9)
    let s = createState(1, 'duel', 'C150', id)
    s.players[1].pos = { x: -Math.sign(p.x) * 7, y: 0 }
    s.players[0].pos = from
    s.players[0].vel = scale(move, c.run)
    const predicted = launchPreview(s.players[0], move, s.tick, s.brake, id)
    for (let t = 0; t < c.windup; t++) s = step(s, { A: { move, ...(!t && shot.A) } }).state
    expect(s.players[0].blade.pos).toEqual(predicted.pos)
    expect(s.players[0].blade.phase).toBe('out')
  }
  for (const offset of [0.29, 0.30, 0.31]) {
    let s = createState(5, 'duel', 'C150', id)
    s.players[0].pos.x = -6 - offset
    const forecast = preview(s.players[0].pos, left, 0, id)
    expect(forecast.how).toBe(offset <= 0.30 ? 'fix' : 'fall')
    for (let i = 0; i < c.duration; i++) s = step(s, i ? {} : { A: { action: { kind: 'dash', dir: left } } }).state
    expect(s.players[0].pos).toEqual(forecast.pos)
    expect(!!s.result).toBe(offset > 0.30)
  }
})

it.each(mapIds)('%s 的五段地形都能從落點繞柱回收到合法岸邊', id => {
  const shape = getMap(id)
  for (const size of c.stages) for (let x = -10; x <= 10; x++) for (let y = -7; y <= 7; y++) {
    const pos = { x, y }
    if (shape.pillars.some(p => dist(p, pos) < c.pillar + c.blade)) continue
    const path = recoveryPath(pos, size, id), nearest = nearestStand(pos, size, id)
    expect(canStand(nearest, size, id)).toBe(true)
    expect(!!path).toBe(dist(nearest, pos) > c.shoreReach + 1e-9)
    expect(canPickUp(nearest, path?.at(-1) ?? pos, arenaVersion, id)).toBe(true)
    if (!path) continue
    expect(path.at(-1)).toEqual(nearest)
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!, d = sub(path[i]!, a)
      expect(wall(a, d, c.blade, id).time).toBe(Infinity)
    }
  }
})

it('顯式原圖與舊入口逐刻動作、位置、武器、事件及結果一致', () => {
  function combat(s: State) {
    const { version, mapId, ...data } = s
    return data
  }
  const paths: Vec[] = [right, { x: 0, y: 1 }, left, { x: 0, y: -1 }]
  let old = createState(731), mapped = createState(731, 'duel', 'C150', 'island-3')
  for (let t = 0; t < 200 && !old.result; t++) {
    const move = paths[Math.floor(t / 30) % paths.length]!
    const packet = { A: { move, ...(!(t % 48) && shot.A) }, B: { move: scale(move, -1) } }
    const a = step(old, packet), b = step(mapped, packet)
    expect(a.frame).toEqual(b.frame)
    expect(a.events).toEqual(b.events)
    expect(combat(a.state)).toEqual(combat(b.state))
    old = a.state
    mapped = b.state
  }
})

it('風車原第 2274 刻反例：回溯滑柱切線可修正，實際穿柱的前探仍禁止', () => {
  const pos = { x: -4.036341670900583, y: -3.0317287421785295 }
  const dir = { x: -0.17237040062910305, y: 0.9850322050506585 }
  let s = createState(62013, 'duel', 'C150', 'grove-1')
  s.tick = 2274
  s.players[0].pos = pos
  s.players[1].pos = { x: -1.8, y: -1.35 }
  const predicted = preview(pos, dir, s.tick, s.mapId)
  expect(predicted.how).toBe('fix')
  expect(predicted.pos.x).toBeCloseTo(-4.5)
  for (let j = 0; j < c.duration; j++) s = step(s, j ? {} : { A: { action: { kind: 'dash', dir } } }).state
  expect(s.result).toBeNull()
  expect(s.players[0].pos).toEqual(predicted.pos)
  const blocked = landing([{ x: 4.68, y: 0.105 }], left, bounds(2280), s.mapId)
  expect(blocked.how).toBe('fall')
})
