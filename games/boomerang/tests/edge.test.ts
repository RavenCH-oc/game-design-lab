import { deepStrictEqual } from 'node:assert'
import { it, expect } from 'vitest'
import { radii, recordReplay, replay } from '../index.ts'
import { edgeExample, type EdgeCase } from '../ui/edge-example.ts'
import { Recap } from '../ui/recap.ts'
import { closestTicks, describePassage } from '../ui/ruling.ts'
import { beyondReach, duelCaption } from '../ui/duel-lab.ts'
import { battleFit, edgeBand } from '../ui/projection.ts'

for (const group of ['A','B','C'] as const) {
  const radius=radii[group]
  for (const swap of [false,true]) {
    const seat=swap?'B':'A'
    function run(offset:number,shot:EdgeCase) {
      const a=edgeExample(radius,offset,shot,swap)
      const {state,ready,frames,moments}=a
      deepStrictEqual(edgeExample(radius,offset,shot,swap).moments,moments)
      const record=JSON.parse(JSON.stringify(recordReplay(state,frames)))
      const first=replay(record)
      deepStrictEqual(first,replay(record))
      deepStrictEqual(first.state,state)
      deepStrictEqual(first.events,moments.slice(1).map(m=>m.events))
      const players=moments[ready]!.view.players
      const actor=players[swap?1:0], rival=players[swap?0:1]
      expect(actor.pos.x).toBeCloseTo(0,10)
      expect(actor.pos.y).toBeCloseTo(4,10)
      expect(rival.pos.x).toBeCloseTo(swap?-offset:offset,10)
      expect(rival.pos.y).toBeCloseTo(0,10)
      const rays=moments.flatMap(m=>m.trace??[])
      expect(rays.every(s=>s.owner===seat && s.radius===radius && s.fraction<=s.until)).toBe(true)
      if (state.result) {
        const hit=rays.at(-1)!
        expect(hit.reason).toBe('hit')
        expect(hit.fraction).toBe(hit.until)
        expect(hit.distance).toBeCloseTo(radius,10)
        expect(moments.at(-1)!.trace).toContain(hit)
      } else {
        expect(rays.at(-1)!.reason).toBe('catch')
        for(const leg of ['out','back']) {
          expect(Math.min(...rays.filter(s=>s.phase===leg).map(s=>s.distance))).toBeCloseTo(offset,10)
        }
      }
      return a
    }

    it(group+' · '+seat+' 席兩投擦身與微調，回看停在實際接觸',()=>{
      const {moments,state}=run(0.518,'sequence')
      const ticks=closestTicks(Recap.example(moments),seat)
      expect(ticks).toEqual({A:[246,304,348,406,448],B:[245],C:[244]}[group])
      for(const [i,t] of ticks.slice(0,-1).entries()) {
        const s=moments[t]!.trace![0]!
        expect(s.phase).toBe(i%2?'back':'out')
        expect(describePassage(s)).toContain('差 2.80 cm')
      }
      expect(state.result?.reason).toBe('out')
      expect(state.tick).toBe(ticks.at(-1))
      expect(run(0.518,'adjusted').state.result?.reason).toBe('out')
    })

    it(group+' · '+seat+' 席分離較遠偏距、完整落空及回程',()=>{
      expect(run(0.61,'straight').state.result?.reason).toBe(group==='C'?'out':undefined)
      expect(run(0.78,'straight').state.result).toBeNull()
      const {moments,state}=run(0.78,'return')
      expect(state.result?.reason).toBe('back')
      const ticks=closestTicks(Recap.example(moments),seat)
      expect(ticks).toEqual([246,group==='A'?303:302])
      expect(moments[246]!.trace![0]!.distance).toBeCloseTo(0.78,10)
    })
  }

  it(group+' · 局內標示、超射程和外緣同源',()=>{
    const view=edgeExample(radius).moments[0]!.view
    expect(duelCaption(view)).toBe({A:'A 原版',B:'B 候選',C:'C 對照'}[group]+' · '+radius.toFixed(2)+' m')
    expect(beyondReach(8+radius,8,view)).toBe(false)
    expect(beyondReach(8+radius+1e-6,8,view)).toBe(true)
    for (const [width,height] of [[1280,720],[360,740],[320,568],[640,640]] as const) {
      const camera=battleFit({x:0,y:0,width,height},width<800,width<height)
      const band=edgeBand(radius,camera.zoom)
      expect(band.path+band.width/2).toBeCloseTo(radius,12)
      expect(band.inner+band.width/2).toBeLessThan(radius)
    }
  })
}
