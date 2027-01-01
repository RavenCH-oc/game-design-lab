import { expect, it } from 'vitest'
import { makeRoute } from '../ai/routes.ts'
import { settings } from '../core/config.ts'
import { sub, wall, zero } from '../core/geometry.ts'

it('拾取目標剛好在擴張圓表面，不把終點浮點誤差當成途中被擋', () => {
  // 極光台：第 198 刻的可站位置與落鏢最近站位。
  const p = { x: 2.904549437345911, y: -0.8497457981074201 }
  const goal = { x: 2.9349593459947894, y: 1.8097469416536156 }
  const t = wall(p, sub(goal, p), settings.radius, 'aurora-1').time
  expect(t).toBeCloseTo(1, 12)
  const route = makeRoute()
  expect(route(p, goal, zero(), 198, 1, 'aurora-1')).toEqual(goal)
  // 同一對端點再朝柱心越過表面就必須繞行。
  const behind = { x: 5.85, y: 3.16 }
  expect(route(p, behind, zero(), 198, 1, 'aurora-1')).not.toEqual(behind)
})
