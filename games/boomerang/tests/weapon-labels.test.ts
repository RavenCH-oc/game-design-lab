import { expect, it } from 'vitest'
import { createState, snapshot, step } from '../index.ts'
import { dot, sub } from '../core/geometry.ts'
import { recorder } from './guide-canvas.ts'

for (const depth of [false,true]) {
  const name = depth ? '立體' : '平面'
  it(name + '單機與直接顯示在折返第一刻朝本人留尾跡，保持武器旋轉連續',()=>{
    const r = recorder(true,false,depth,true)
    let state = createState(42,'throw')
    state.players[1].pos.y = 4
    let previous = 0, sawTurn = false
    for (let n = 1; n < 140; n++) {
      state = step(state,n === 1 ? { A:{ action:{ kind:'throw',dir:{ x:1,y:0 } } } } : {}).state
      const v = snapshot(state), p = v.players[0], b = p.blade
      r.draw(v,v,v.tick,false)
      if (b.phase === 'back' && b.age === 0) {
        const tail = r.lines.find(l => l.width === 0.17)!.points
        expect(tail[1]).toEqual(b.pos)
        expect(dot(sub(tail[1]!,tail[0]!),sub(p.pos,b.pos))).toBeGreaterThan(0)
        sawTurn = true
      }
      if (!depth && b.phase !== 'held') {
        expect(Math.abs(r.spins[0]! - previous)).toBeLessThanOrEqual(0.5800001)
        previous = r.spins[0]!
      }
    }
    expect(sawTurn).toBe(true)
  })

  it(name + '實戰只有本人落鏢標示能拾取，合成戰例改列席位',()=>{
    const r = recorder(true,false,depth,true)
    const v = snapshot(createState(51,'duel','C150','aurora-1',4))
    for (const p of v.players) {
      p.blade.phase = 'down'
      p.blade.pos = { x:p.pos.x * 0.5, y:p.pos.y * 0.5 }
    }
    r.draw(v)
    expect(r.labels.filter(l=>l === '拾')).toHaveLength(1)
    expect(r.labels.filter(l=>l === '敵鏢')).toHaveLength(3)
    r.draw(v,v,v.tick,false,true)
    expect(r.labels.filter(l=>l.endsWith('鏢'))).toEqual(['A 鏢','B 鏢','C 鏢','D 鏢'])
  })
}

it('經典平面保留原落鏢標示',()=>{
  const r = recorder()
  const v = snapshot(createState(42))
  v.players[1].blade.phase = 'down'
  r.draw(v)
  expect(r.labels).toContain('拾')
})
