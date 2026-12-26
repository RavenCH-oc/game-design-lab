// 開封後的尋路診斷。重建已知超時空檔，固定取第 400 刻，對同一張公開快照比較兩個繞側方向。
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { forecast } from '../ai/forecast.ts'
import { chooseWalk, stoppable } from '../ai/motion.ts'
import { profiles } from '../ai/profiles.ts'
import { makeRoute } from '../ai/routes.ts'
import { bounds, crossesVoid, length, zero } from '../core/geometry.ts'
import { canPickUp, nearestStand } from '../core/recovery.ts'
import { createState, snapshot, step, type Vec } from '../index.ts'
import { openGroup } from './ai-opening-report.ts'
import { rebuild, seatsFor } from './ai-opening-replay.ts'

export function inspectCorners() {
  const { rows, info } = openGroup('holdout')
  const watch = rows.filter(r => r.wait > 420)
  const at = 400, size = bounds(at)
  const format = (p: Vec) => [p.x.toFixed(4), p.y.toFixed(4)].join(',')
  return watch.flatMap(r => {
    const roster = seatsFor(r), record = rebuild(r, info)
    let state = createState(record.seed, record.start, 'C150', r.map, 4)
    for (const frame of record.frames.slice(0, at)) state = step(state, frame).state
    const world = snapshot(state)
    assert.equal(world.players.filter(p => !p.dead).length, 2)
    return world.players.flatMap((self, index) => {
      const mode = roster[index]!.mode
      if (self.dead || mode === 'still') return []
      assert.ok(mode !== 'sparring')
      assert.ok(record.frames.slice(at - 10, at + 11).every(f => !f[self.id]?.move))
      const foe = world.players.find(p => !p.dead && p.id !== self.id)!
      assert.ok(length(self.vel) === 0 && length(foe.vel) === 0)
      const level = profiles[mode], target = forecast(foe, level.horizon, world), move = zero()
      const stand = self.blade.phase === 'down' ? nearestStand(self.blade.pos, size, r.map) : foe.pos
      if (self.blade.phase === 'down') assert.ok(canPickUp(stand, self.blade.pos, state.version, r.map))
      const route = makeRoute()
      return [-1, 1].map(side => {
        const goal = route(self.pos, stand, move, at, side, r.map)
        assert.notEqual(goal, stand)
        const trial = chooseWalk({ self, world, level, side, move, target, threats: [target], goal, distance: 0, dodge: true })
        const unsafe = trial.path.findIndex((q, i, path) => i && crossesVoid(path[i - 1]!, q, size, r.map))
        return { map: r.map, serial: r.serial, group: r.role, focus: r.seat, label: r.label, bot: self.id, mode,
          side, pos: format(self.pos), target: format(stand), goal: format(goal),
          cutsHole: crossesVoid(self.pos, goal, size, r.map), move: format(trial.move),
          still: !length(trial.move), unsafe, accepted: stoppable(self, trial.move, world) }
      })
    })
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.table(inspectCorners())
}
