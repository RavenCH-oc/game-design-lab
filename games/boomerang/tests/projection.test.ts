import { expect, it } from 'vitest'
import { project, unproject } from '../ui/arena.ts'

it('投影與方向反解在四象限及外緣一致', () => {
  for (const x of [-9, 0, 9]) for (const y of [-6, 0, 6]) {
    const v = unproject(project({ x, y }))
    expect(v.x).toBeCloseTo(x)
    expect(v.y).toBeCloseTo(y)
  }
})
