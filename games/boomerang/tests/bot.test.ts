import { expect, it } from 'vitest'
import { canStart, createBot, createState, step, view } from '../index.ts'
import type { State } from '../index.ts'

it('陪練先反應再走近拾鏢，遠處落鏢則站定召回', () => {
  function dropped(x: number): State {
    const s = createState(7, 'throw')
    s.players[0].blade.phase = 'down'
    s.players[0].blade.pos = { x, y: s.players[0].pos.y }
    return s
  }
  for (const x of [-1.4, 5]) {
    let s = dropped(x)
    const bot = createBot(42)
    const events: string[] = []
    for (let i = 0; i < 52; i++) {
      const cmd = bot(view(s, 'A'))
      if (cmd.action) expect(canStart(s.players[0], cmd.action.kind)).toBe(true)
      const next = step(s, { A: cmd })
      s = next.state
      if (i < 5) expect(s.players[0].pos.x).toBe(-2.9)
      events.push(...next.events.map(e => e.type))
    }
    expect(events).toContain(x === 5 ? 'recalled' : 'pickup')
  }
})

it('陪練遇到正面威脅能閃避，固定投擲僅在指定刻出手', () => {
  const s = createState(2, 'throw')
  s.players[1].blade = { phase: 'out', age: 1, pos: { x: 0, y: -1.35 }, dir: { x: -1, y: 0 } }
  const bot = createBot(7), fixed = createBot(7, 'fixed')
  for (let i = 0; i <= 5; i++) {
    s.tick = i
    const cmd = bot(view(s, 'A'))
    expect(cmd.action?.kind).toBe(i === 5 ? 'dash' : undefined)
    expect(fixed(view(s, 'A')).action).toBeUndefined()
  }
  s.tick = 30
  expect(fixed(view(s, 'A')).action?.kind).toBe('throw')
})
