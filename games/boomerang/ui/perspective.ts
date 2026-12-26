import type { Input, Seat, Vec } from '../index.ts'
import type { Update } from '../protocol.ts'
import { actors, lineup, seatIds } from '../roster.ts'

const turn = ({ x, y }: Vec) => ({ x: -x, y: -y })
const reversed = (id: Seat) => id === 'B' || id === 'D'

// 對角出生點兩兩對調。真人在自己畫面永遠是 A，世界座標只在右側出生時半轉。
export function relativeSeat(viewer: Seat, seat: Seat) {
  return seatIds[seatIds.indexOf(viewer) ^ seatIds.indexOf(seat)]!
}

const reasons = { out:'去程鏢', back:'回程鏢', slash:'揮砍', kick:'踢落', fall:'墜落',
  collapse:'塌陷', leave:'離席淘汰', time:'時間到', double:'同刻淘汰' }
// 以原始席位和上一局陣容作結算。先出局者的死因可能與最後一擊不同。
export function verdict(seat: Seat, m: Pick<Update,'cast'|'finalCast'|'world'|'forfeit'>) {
  if (m.forfeit) return (seat === m.forfeit ? '落敗' : '勝利') + ' · 斷線棄權'
  const result = m.world.result
  if (!result) return ''
  const winner = result.winner
  const title = winner === seat ? '勝利' : winner ? '落敗' : '平手'
  if (m.world.players.length === 2) return title + ' · ' + reasons[result.reason]
  const fate = result.deaths.find(death => death.id === seat)
  const name = winner && winner !== seat ? ' · ' + winner + ' ' + actors[(m.finalCast ?? m.cast)[winner]].name + '勝出' : ''
  return title + ' · ' + reasons[fate?.cause ?? result.reason] + name
}
export function outgoing(seat: Seat, input: Input) {
  if (!reversed(seat)) return input
  const { move, aim, action, cancel } = input
  return { move: move && turn(move), aim: aim && turn(aim), cancel,
    action: action && { kind: action.kind, dir: turn(action.dir) } }
}

export function localView(seat: Seat, update: Update) {
  const { world, events } = structuredClone({ world: update.world, events: update.events })
  const cast = lineup()
  const relative = (id: Seat) => relativeSeat(seat, id)
  for (const p of world.players) {
    cast[relative(p.id)] = (update.finalCast ?? update.cast)[p.id]
    p.id = relative(p.id)
    p.team = seatIds.indexOf(p.id) + 1
    if (!reversed(seat)) continue
    p.pos = turn(p.pos)
    p.vel = turn(p.vel)
    p.face = turn(p.face)
    p.blade.pos = turn(p.blade.pos)
    p.blade.dir = turn(p.blade.dir)
    if (p.stance) p.stance.dir = turn(p.stance.dir)
    if (p.dash) p.dash.dir = turn(p.dash.dir)
  }
  world.players.sort((a, b) => a.team - b.team)
  if (world.result) {
    if (world.result.winner) world.result.winner = relative(world.result.winner)
    for (const d of world.result.deaths) d.id = relative(d.id)
  }
  for (const { event } of events) {
    if ('id' in event) event.id = relative(event.id)
    if (event.type === 'shore' && reversed(seat)) event.path = event.path.map(turn)
    if (event.type === 'end' && world.result) event.result = world.result
  }
  return { world, cast, events: events.map(e => e.event) }
}
