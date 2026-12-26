import { expect, it } from 'vitest'
import { measurements } from './aim3d.ts'
import { createState, snapshot, step } from '../index.ts'
import { dist } from '../core/geometry.ts'
import { recorder } from './guide-canvas.ts'
import { projected } from './projection3d.mjs'

it('三維正交矩陣、前景小圈、預覽、白線和實際送招同座標，保留 180 度反例',()=>{
  const {matrix,divergence,data}=measurements()
  expect(matrix.screens).toBe(80)
  expect(matrix.maxCssError).toBeLessThan(.01)
  expect(matrix.maxInverse).toBeLessThan(1e-9)
  expect(data).toHaveLength(180)
  for (const row of data) {
    expect(row.rings).toBe(row.frames)
    expect(row.frames).toBeGreaterThan(15)
    expect(Math.max(row.maxLabelPx,row.maxRingError,row.maxRelativeJump,row.maxPathError)).toBeLessThan(.01)
    expect(row.maxMarkError).toBeLessThan(1e-9)
  }
  expect(data.some(d=>d.blocked>0)).toBe(true)
  expect(divergence).toHaveLength(10)
  for (const d of divergence) {
    expect(d.visual).toBeCloseTo(180,5)
    expect(d.white).toBeLessThan(1e-9)
  }
},10000)

it('去回程與折返的立體鏢中心、尾跡和文字在橫直式都使用同一位置',()=>{
  for (const portrait of [false,true]) {
    const r=recorder(true,portrait,true), cam=r.camera
    const image=projected(cam,cam.area.width,cam.area.height)
    let s=createState(10,'duel','C150','harbor-1')
    const phases=new Set<string>()
    for (let i=0;i<160;i++) {
      s=step(s,i===0?{A:{action:{kind:'throw',dir:{x:0,y:1}}}}:{}).state
      const b=s.players[0].blade
      if (b.phase==='held') continue
      phases.add(b.phase)
      r.draw(snapshot(s))
      const mesh=image(b.pos,.19)
      if (b.phase!=='hover') {
        const tail=r.lines.find(l=>l.width===.17)!.points.at(-1)!
        expect(dist(image(tail),mesh)).toBeLessThan(1e-8)
      }
      const label=r.positions.find(l=>['去','回','停'].includes(l.text))!
      // 文字防裁切會靠邊，飛鏢中心本身不可釘在邊界。
      if (mesh.x>20 && mesh.x<cam.area.width-20) expect(Math.abs(label.x-mesh.x)).toBeLessThan(1e-8)
    }
    expect([...phases]).toEqual(['out','hover','back'])
  }
})
