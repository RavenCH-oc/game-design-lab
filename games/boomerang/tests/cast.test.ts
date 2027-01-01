import { expect, it } from 'vitest'
import { actorIds, actors } from '../roster.ts'
import { auditActor, auditBlade } from './cast-roundtrip.mjs'

for (const id of actorIds) {
  it(actors[id].name + ' 重新載入 GLB 後逐刻核對十二種動作、著地、持鏢與關節', async () => {
    const data = await auditActor(id)
    expect(data.height).toBeGreaterThan(1.2)
    expect(data.height).toBeLessThan(1.6)
    expect(data.meshes).toBeLessThanOrEqual(16)
    expect(data.triangles).toBeLessThan(12000)
    expect(data.frames).toBeGreaterThan(400)
  })
}

it('飛鏢模型重新載入後保持 XZ 平面與外觀尺寸', async () => {
  const [x,y,z] = await auditBlade()
  expect(x).toBeCloseTo(.565,4)
  expect(y).toBeLessThan(.1)
  expect(z).toBeCloseTo(.312,4)
})
