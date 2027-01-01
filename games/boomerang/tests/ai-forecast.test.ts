import { expect, it } from 'vitest'
import { createBot, createState, player, settings, step, view } from '../index.ts'
import { forecast } from '../ai/forecast.ts'
import { add, sub, unit } from '../core/geometry.ts'

// 靜止投擲者、沒有別人介入。預測須在每刻與真實飛行相符，包含前搖與折返的銜接。
for (const [map, y, stop] of [
  ['harbor-1', -4, 'catch'],
  ['aurora-1', 2.15, 'wall'],
  ['island-3', 0, 'wall'],
] as const) {
  it(map + ' 預測鏢路到撞柱或接鏢，過程不改寫對手視野', () => {
    let s = createState(1, 'duel', 'C150', map)
    const [a, b] = s.players
    a.pos = a.blade.pos = { x: 6, y: -4 }
    b.pos = b.blade.pos = { x: -7, y }
    b.stance = { kind: 'throw', dir: { x: 1, y: 0 }, left: settings.windup }
    const sight = view(s, 'A')
    const prediction = forecast(player(sight.world, 'B'), 140, sight.world)
    expect(sight).toEqual(view(s, 'A'))
    let outward = 0, hover = 0, back = 0, stopped = false
    for (let tick = 1; tick <= 140; tick++) {
      const prev = s.players[1].blade
      const next = step(s)
      s = next.state
      const ray = prediction.rays[tick]
      expect(Boolean(ray)).toBe(prev.phase === 'out' || prev.phase === 'back')
      if (prev.phase === 'out') outward++
      if (prev.phase === 'hover') hover++
      if (prev.phase === 'back') back++
      if (ray) {
        expect(ray.from).toEqual(prev.pos)
        if (!next.events.some(e => e.type === 'catch')) {
          expect(add(ray.from, ray.delta, Math.min(1, ray.until))).toEqual(s.players[1].blade.pos)
        }
      }
      if (next.events.some(e => e.type === 'catch' || e.type === 'wall')) {
        expect(next.events).toContainEqual({ type: stop, id: 'B' })
        expect(prediction.armedAt).toBe(stop === 'catch' ? tick : Infinity)
        stopped = true
        break
      }
    }
    expect(stopped).toBe(true)
    if (stop === 'catch') {
      expect(outward).toBe(settings.outgoing)
      expect(hover).toBe(settings.hover)
      expect(back).toBeGreaterThan(0)
    } else expect(back).toBe(0)
  })
}

it('混戰中會選擇稍遠的失鏢者，對方離場會轉敵，第三名對手來鏢時先應對', () => {
  const s = createState(7, 'duel', 'C150', 'harbor-1', 4)
  const [a, b] = s.players, c = player(s, 'C'), d = player(s, 'D')
  a.pos = a.blade.pos = { x: 0, y: 0 }
  b.pos = b.blade.pos = { x: -1.7, y: 2.3 }
  c.pos = { x: 0, y: -3.3 }
  c.blade.phase = 'down'
  c.blade.pos = { x: 1.6, y: -3.3 }
  d.pos = d.blade.pos = { x: 0, y: 5 }
  const risk = structuredClone(s)
  player(risk, 'D').blade = { phase: 'out', age: 0, dir: { x: 0, y: -1 }, pos: { x: 0, y: 1.7 } }
  const attack = createBot(45, 'master'), defend = createBot(45, 'master')
  attack(view(s, 'A'))
  defend(view(risk, 'A'))
  s.tick = risk.tick = 1
  expect(attack(view(s, 'A')).aim).toEqual(unit(sub(c.pos, a.pos)))
  expect(defend(view(risk, 'A')).action).toEqual({ kind: 'slash', dir: { x: 0, y: 1 } })
  c.dead = 'leave'
  for (s.tick = 2; s.tick < 4; s.tick++) attack(view(s, 'A'))
  expect(attack(view(s, 'A')).aim).toEqual(unit(sub(b.pos, a.pos)))
})
