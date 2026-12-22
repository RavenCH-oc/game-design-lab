import { expect, it } from 'vitest'
import { createState, launchPreview, player, preview, settings as c, step, type Vec } from '../index.ts'
import { add, dist, scale, sub, unit, zero } from '../core/geometry.ts'
import { aim, stickVector, type Drag } from '../ui/gesture.ts'
import { bouncePoint, fit, onScreen, project, screenPoint, shotPreview, unproject, worldPoint } from '../ui/projection.ts'

function close(a: Vec, b: Vec) { expect(dist(a, b)).toBeLessThan(1e-8) }

for (const [label, touch, portrait, width, height] of [
  ['直式', true, true, 348, 571], ['橫式', true, false, 508, 348],
  ['短橫屏', true, false, 398, 268], ['桌機', false, false, 1194, 452],
] as const) {
  const camera = fit({ x: 17, y: 39, width, height }, touch, portrait)
  const invert = (v: Vec, delta: boolean) => worldPoint(camera, v, delta)
  const screen = (v: Vec) => screenPoint(camera, v)
  it(label + '地表四角及出生點可見，絕對座標與位移可反解', () => {
    for (const x of [-9, 0, 9]) for (const y of [-6, 0, 6]) {
      const p = { x, y }, v = screen(p)
      close(unproject(project(p, camera), camera), p)
      close(invert(v, false), p)
      expect(v.x).toBeGreaterThan(17)
      expect(v.y).toBeGreaterThan(39)
      expect(v.x).toBeLessThan(17 + width)
      expect(v.y).toBeLessThan(39 + height)
    }
    const [a, b] = createState(0).players.map(p => screen(p.pos))
    expect(portrait ? a!.y > b!.y : a!.x < b!.x).toBe(true)
  })

  it(label + '八方向移動、瞄準、衝刺和投擲預覽符合螢幕與核心', () => {
    for (let n = 0; n < 8; n++) {
      const angle = n * Math.PI / 4, d = { x: Math.cos(angle), y: Math.sin(angle) }
      const drag: Drag = { kind: 'throw', slot: 'throw', id: 2, pressedAt: 0, origin: zero(), delta: scale(d, 240), canceled: false }
      const dir = aim(drag, invert, zero(), zero(), zero())
      close(stickVector(drag.delta, 54, invert, 'standard', false), dir)
      close(unit(project(dir, camera)), d)

      let shot = createState(0), dash = createState(0)
      const pos = player(shot, 'A').pos, ray = shotPreview(pos, dir), hint = preview(pos, dir, 0)
      close(unit(sub(screen(ray.end), screen(pos))), d)
      close(unit(sub(screen(hint.path[1]!), screen(pos))), d)
      const marker = onScreen(camera, pos, ray.end, camera.zoom * 0.5)
      close(unit(sub(screen(marker.pos), screen(pos))), d)
      if (!marker.clipped) close(marker.pos, ray.end)
      const action = (kind: 'dash' | 'throw') => ({ A: { action: { kind, dir } } })
      for (let i = 0; i < c.windup + c.outgoing; i++) {
        shot = step(shot, i ? {} : action('throw')).state
        if (i < c.duration) dash = step(dash, i ? {} : action('dash')).state
      }
      close(player(dash, 'A').pos, hint.pos)
      expect(dash.result?.reason === 'fall').toBe(hint.how === 'fall')
      const blade = player(shot, 'A').blade
      close(blade.pos, ray.end)
      expect(blade.phase).toBe(ray.blocked ? 'down' : 'hover')
    }
  })
}

it('投擲虛線停在第一根柱的擴張圓，擦外側及跨坑則畫到完整射程', () => {
  const dir = { x: 1, y: 0 }, start = { x: -6.5, y: 0 }
  const wall = shotPreview(start, dir)
  expect(wall.blocked).toBe(true)
  expect(wall.distance).toBeCloseTo(6.5 - 3.45 - c.pillar - c.blade)
  for (const y of [c.pillar + c.blade + 0.001, -3]) {
    const pos = { x: -4, y }, shot = shotPreview(pos, dir)
    expect(shot.blocked).toBe(false)
    close(shot.end, add(pos, dir, c.range))
  }
})

it('場外折返仍保留完整射程，邊緣箭頭在同一射線上', () => {
  for (const portrait of [true, false]) {
    const area = { x: 20, y: 40, width: portrait ? 335 : 580, height: portrait ? 580 : 335 }
    const camera = fit(area, true, portrait), pos = { x: -6.5, y: 0 }
    const shot = shotPreview(pos, { x: -1, y: 0.6 })
    const marker = onScreen(camera, pos, shot.end, 12)
    expect(shot.distance).toBe(c.range)
    expect(marker.clipped).toBe(true)
    expect(dist(marker.pos, pos)).toBeLessThan(shot.distance)
    close(unit(sub(marker.pos, pos)), unit(sub(shot.end, pos)))
    const edge = screenPoint(camera, marker.pos)
    if (portrait) expect(edge.y).toBeCloseTo(area.y + area.height - 12)
    else expect(edge.x).toBeCloseTo(area.x + 12)
  }
})

it('滿速橫移時從九刻後的出手點點投，手瞄仍沿指定方向', () => {
  const up = { x: 0, y: -1 }, right = { x: 1, y: 0 }
  for (const manual of [false, true]) {
    let s = createState(41, 'throw')
    const [p, enemy] = s.players
    p.vel = scale(up, c.run)
    const from = launchPreview(p, up, 0, s.brake)
    close(from.pos, add(p.pos, up, 0.75))
    const drag: Drag = { kind: 'throw', slot: 'throw', id: 2, pressedAt: 0,
      origin: zero(), delta: manual ? scale(right, 95) : zero(), canceled: false }
    const dir = aim(drag, v => v, up, sub(enemy.pos, from.pos), p.face)
    close(dir, manual ? right : unit(sub(enemy.pos, from.pos)))
    for (let i = 0; i < c.outgoing + c.windup && !s.result; i++) {
      s = step(s, { A: { move: i < c.windup ? up : undefined, action: i ? undefined : { kind: 'throw', dir } } }).state
    }
    expect(s.result?.reason).toBe(manual ? undefined : 'out')
  }
})

it('短彈回沿事件折線，長短不一的線段按實際距離播放', () => {
  const points = [zero(), { x: 1, y: 0 }, { x: 1, y: 3 }]
  close(bouncePoint(points, 0), zero())
  close(bouncePoint(points, 0.25), points[1]!)
  close(bouncePoint(points, 0.75), { x: 1, y: 2 })
  close(bouncePoint(points, 1), points[2]!)
})
