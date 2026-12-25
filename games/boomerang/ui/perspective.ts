import { other, type Input, type Seat, type Vec } from '../index.ts'
import type { Update } from '../protocol.ts'

const turn = ({ x, y }: Vec) => ({ x: -x, y: -y })

// 顯示層固定青方為自己。B 席把對稱場地轉半圈，送出前反轉回世界方向。
export function outgoing(seat: Seat, input: Input) {
  if (seat === 'A') return input
  const { move, aim, action, cancel } = input
  return { move: move && turn(move), aim: aim && turn(aim), cancel,
    action: action && { kind: action.kind, dir: turn(action.dir) } }
}

export function localView(seat: Seat, update: Update) {
  const { world, events } = structuredClone(update)
  if (seat === 'B') {
    world.players.reverse()
    for (const p of world.players) {
      p.id = other(p.id)
      p.team = p.id === 'A' ? 1 : 2
      p.pos = turn(p.pos)
      p.vel = turn(p.vel)
      p.face = turn(p.face)
      p.blade.pos = turn(p.blade.pos)
      p.blade.dir = turn(p.blade.dir)
      if (p.stance) p.stance.dir = turn(p.stance.dir)
      if (p.dash) p.dash.dir = turn(p.dash.dir)
    }
    if (world.result) {
      if (world.result.winner) world.result.winner = other(world.result.winner)
      for (const d of world.result.deaths) d.id = other(d.id)
    }
    for (const { event } of events) {
      if ('id' in event) event.id = other(event.id)
      if (event.type === 'shore') event.path = event.path.map(turn)
      if (event.type === 'end' && world.result) event.result = world.result
    }
  }
  return { world, events: events.map(e => e.event) }
}
