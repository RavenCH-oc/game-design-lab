import { expect, it } from 'vitest'
import { canStart, createBot, createState, limit, mapIds, player, recordReplay, replay, step, view,
  type Difficulty, type Event, type Frame, type Input, type Seat, type State } from '../index.ts'
import { levels, profiles } from '../ai/profiles.ts'
import { tacticalBot } from '../ai/tactics.ts'
import { length } from '../core/geometry.ts'

function freeze(value: object) {
  for (const child of Object.values(value)) if (child && typeof child === 'object') freeze(child)
  Object.freeze(value)
}

function duel() {
  return createState(71, 'block', 'C150', 'harbor-1')
}

function observe(s: State, ticks: number, level: Difficulty = 'master') {
  const ai = createBot(9777, level)
  const inputs: Input[] = [], events: Event[] = []
  while (!s.result && s.tick < ticks) {
    const sight = view(s, 'A')
    freeze(sight)
    const A = ai(sight)
    inputs.push(A)
    const next = step(s, { A })
    events.push(...next.events)
    s = next.state
  }
  return { state: s, inputs, events }
}

for (const mode of levels) {
  it(mode + ' 僅看公開資訊，反應要等觀察延遲，不讀移動路徑、場次種子、待發招或陣列順序', () => {
    const a = createState(89, 'duel', 'C150', 'harbor-1', 4)
    const b = structuredClone(a)
    b.seed = 123456
    b.pending.A = { command: { kind: 'slash', dir: a.players[0].face }, until: 7 }
    b.paths.B = [{ x: 0, y: 2 }]
    b.players.reverse()
    const first = createBot(17, mode), second = createBot(17, mode)
    for (let tick = 0; tick < 35; tick++) {
      a.tick = b.tick = tick
      const sight = view(a, 'D')
      expect(Object.keys(sight.world).sort()).toEqual(['brake', 'mapId', 'players', 'result', 'tick'])
      freeze(sight)
      const action = first(sight)
      expect(action).toEqual(second(view(b, 'D')))
      if (tick < profiles[mode].delay) {
        expect(length(action.move!)).toBe(0)
        expect(action.action).toBeUndefined()
      }
    }
    player(a, 'D').dead = 'leave'
    expect(first(view(a, 'D'))).toEqual({})
  })
}

for (const map of mapIds) {
  it(map + ' 同刻四席共用真人輸入，重建實例、重播與事件一致', () => {
    const s = createState(17, 'duel', 'C150', map, 4)
    const actors = s.players.map(({ id }, i) => {
      const mode = levels[i]!
      return { id, first: createBot(501 + i, mode), second: createBot(501 + i, mode) }
    })
    let state = s, invalid = 0, diverged = 0
    const frames: Frame[] = [], events: Event[][] = []
    while (!state.result && state.tick < limit) {
      const inputs: Partial<Record<Seat, Input>> = {}
      for (const { id, first, second } of actors) {
        const p = player(state, id), next = first(view(state, id))
        if (JSON.stringify(next) !== JSON.stringify(second(view(state, id)))) diverged++
        if (p.dead && Object.keys(next).length) invalid++
        if (next.move && !(length(next.move) <= 1 + 1e-9)) invalid++
        if (next.aim && !(Math.abs(length(next.aim) - 1) < 1e-9)) invalid++
        const cmd = next.action
        if (cmd && (!canStart(p, cmd.kind) || !(Math.abs(length(cmd.dir) - 1) < 1e-9) ||
          cmd.kind === 'recall' && next.move && length(next.move))) invalid++
        inputs[id] = next
      }
      const next = step(state, inputs)
      frames.push(next.frame)
      events.push(next.events)
      state = next.state
    }
    expect(state.result).not.toBeNull()
    expect(invalid).toBe(0)
    expect(diverged).toBe(0)
    const rec = JSON.parse(JSON.stringify(recordReplay(state, frames)))
    const checked = replay(rec)
    expect(checked.events).toEqual(events)
    expect(checked.state).toEqual(state)
    for (const { id, first } of actors) expect(first(view(state, id))).toEqual({})
  })
}

it('大師正面格擋去程與折返，回程方向依主人位置重算', () => {
  for (const back of [false, true]) {
    const s = duel(), [a, b] = s.players
    if (back) {
      a.pos = { x: 0, y: 0 }
      b.pos = { x: -2, y: 0 }
      b.blade = { phase: 'back', age: 20, pos: { x: 1.4, y: 0 }, dir: { x: 1, y: 0 } }
    } else b.blade = { phase: 'out', age: 0, pos: { x: -0.8, y: 0 }, dir: { x: -1, y: 0 } }
    const trial = observe(s, 8)
    expect(trial.events).toContainEqual({ type: 'parry', id: 'A' })
    expect(trial.state.result).toBeNull()
  }
})

it('柱邊落鏢沿可站點拾回，遠鏢安全時站定召回，岸邊能踢落', () => {
  const near = duel(), [a, b] = near.players
  a.pos = { x: -1, y: 0 }
  b.pos = { x: 8, y: -4 }
  a.blade.phase = 'down'
  a.blade.pos = { x: -2.37, y: 0 }
  expect(observe(near, 25).events).toContainEqual({ type: 'pickup', id: 'A' })
  const far = duel()
  far.players[0].blade.phase = 'down'
  far.players[0].blade.pos = { x: 1.9, y: 4 }
  far.players[1].pos = { x: 6, y: 0 }
  expect(observe(far, 50).events).toContainEqual({ type: 'recalled', id: 'A' })
  const edge = duel()
  edge.players[0].pos = { x: 6.25, y: 0 }
  edge.players[1].pos = { x: 7.35, y: 0 }
  edge.players[0].blade.phase = 'down'
  edge.players[0].blade.pos = { x: 0, y: 0 }
  expect(observe(edge, 8).state.result).toMatchObject({ winner: 'A', reason: 'kick' })
})

it('明示地圖的舊陪練閃避時不併送站定召回', () => {
  const s = duel(), [a, b] = s.players
  a.blade.phase = 'down'
  a.blade.pos = { x: 1.9, y: 4 }
  a.cooldown = 40
  b.blade = { phase: 'out', age: 0, pos: { x: 0, y: 0 }, dir: { x: -1, y: 0 } }
  const bot = createBot(1, 'sparring')
  for (let i = 0; i <= 5; i++) {
    s.tick = i
    const input = bot(view(s, 'A'))
    if (i === 5) expect(length(input.move!)).toBeGreaterThan(0)
    expect(input.action).toBeUndefined()
  }
})

it('舊陪練沿同一條射線投擲時依當前地圖判柱，浮島可通過，極光台受阻', () => {
  for (const map of [undefined, 'island-3', 'aurora-1'] as const) {
    const s = createState(42, 'duel', 'C150', map)
    s.players[0].pos = { x: -6.5, y: 2.15 }
    s.players[1].pos = { x: -2, y: 2.15 }
    const ai = createBot(1, 'sparring')
    for (s.tick = 0; s.tick < 5; s.tick++) ai(view(s, 'A'))
    expect(ai(view(s, 'A')).action?.kind).toBe(map === 'aurora-1' ? undefined : 'throw')
  }
})

it('普通僅在四人模式延長側移試探，近身立即結束，出招仍遵守延遲', () => {
  for (const seats of [2, 4] as const) {
    const s = createState(42, 'duel', 'C150', 'harbor-1', seats)
    const ai = createBot(1, 'normal')
    const control = tacticalBot(1, 'normal', { ...profiles.normal, royaleScout: 45 })
    let diff = 0
    for (s.tick = 0; s.tick < 90; s.tick++) {
      if (JSON.stringify(ai(view(s, 'A'))) !== JSON.stringify(control(view(s, 'A')))) diff++
    }
    expect(diff > 0).toBe(seats === 4)
  }
  const s = createState(42, 'duel', 'C150', 'harbor-1', 4)
  const a = s.players[0]
  player(s, 'C').pos = { x: a.pos.x + 1, y: a.pos.y }
  const ai = createBot(1, 'normal')
  for (s.tick = 0; s.tick < profiles.normal.delay; s.tick++) expect(ai(view(s, 'A')).action).toBeUndefined()
  expect(ai(view(s, 'A')).action?.kind).toBe('slash')
})

it('等距的兩名對手互換席位再反轉陣列，選敵和招式方向仍跟著場上位置', () => {
  const first = createState(8, 'duel', 'C150', 'harbor-1', 4)
  const positions = [{ x: 0, y: 0 }, { x: 1, y: -1 }, { x: 1, y: 1 }, { x: -6, y: 3 }]
  for (const [i, p] of first.players.entries()) {
    p.pos = p.blade.pos = positions[i]!
    p.face = { x: 1, y: 0 }
  }
  const second = structuredClone(first)
  second.players[1].id = 'C'
  second.players[2]!.id = 'B'
  second.players.reverse()
  for (const mode of [...levels, 'sparring'] as const) {
    const a = createBot(83, mode), b = createBot(83, mode)
    for (let tick = 0; tick <= 35; tick++) {
      first.tick = second.tick = tick
      expect(a(view(first, 'A'))).toEqual(b(view(second, 'A')))
    }
  }
})
