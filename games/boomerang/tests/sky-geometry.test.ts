import { expect, it } from 'vitest'
import { canStart, createTerrain, getTerrain, ground, preview, settings, step,
  type Landing, type NewTerrainId, type State, type Vec } from '../index.ts'
import { hold } from '../core/actions.ts'
import { add, crossesVoid, dist, scale, sub, unit } from '../core/geometry.ts'
import { canPickUp, canStand, nearestStand, recoveryPath } from '../core/recovery.ts'
import { skyCrossings, skyFaces, skyRegion } from '../core/sky.ts'

const sky = getTerrain('sky-1'), altar = getTerrain('altar-3')
const east = {x:1, y:0}

// 直接安置合法測試起點，不藉由改掉冷卻或時間讓同一局超出限制。
function at(id: NewTerrainId, tick: number, pos: Vec) {
  const s = createTerrain(90210,id,2)
  s.tick = tick
  s.players[0].pos = pos
  s.players[1].pos = id === 'sky-1' ? {x:4.75,y:1.35} : {x:0,y:2.4}
  for (const p of s.players) {
    hold(p)
    expect(canStand(p.pos,getTerrain(id).stages.find(b=>b.tick===tick)!,id)).toBe(true)
  }
  return s
}

function dash(s: State, dir: Vec, how: Landing) {
  const expected = preview(s.players[0].pos,dir,s.tick,s.mapId)
  expect(expected.how).toBe(how)
  expect(canStart(s.players[0],'dash')).toBe(true)
  for (let i = 1; i <= settings.duration; i++) {
    const n = step(s,i===1 ? { A:{ action:{ kind:'dash',dir } } } : {})
    s = n.state
    if (i === settings.duration) expect(n.events).toContainEqual({type:'land',id:'A',how})
    else {
      expect(s.result).toBeNull()
      expect(dist(s.players[0].pos,expected.path[i]!)).toBeLessThan(1e-9)
    }
  }
  expect(dist(s.players[0].pos,expected.pos)).toBeLessThan(1e-9)
  expect(s.result?.reason).toBe(how === 'fall' ? 'fall' : undefined)
  return s
}

it('浮空島岸線、斜角與中央分離，沿岸可走但無法步行跨過缺口', () => {
  expect(sky.stages[0]).toEqual({tick:0,x:9,y:6,cut:0})
  expect(sky.walls).toEqual([])
  expect(sky.holes).toEqual([])
  for (const x of [-1,1]) for (const y of [-1,1]) {
    const b = sky.stages[0]!
    for (const [u,v] of [[4,0],[4,2.2],[2.5,3],[1,3.8],[1,4.9],[1,6]] as const) {
      expect(ground({x:x*u, y:y*v},b,'sky-1')).toBe(true)
      expect(ground({x:x*(u-1e-6), y:y*v},b,'sky-1')).toBe(false)
    }
    expect(ground({x:2*x,y:1.5*y},b,'sky-1')).toBe(true)
    expect(ground({x:2*x,y:1.500001*y},b,'sky-1')).toBe(false)
    // 兩端都站得住，距離僅數微米的線段仍可跨過斜岸凹角。
    const a = {x:x*(4+1e-6), y:y*(2.2-1e-6)}
    const q = {x:x*(4-1.875e-6), y:y*(2.2+1e-6)}
    expect(ground(a,b,sky.id) && ground(q,b,sky.id)).toBe(true)
    expect(crossesVoid(a,q,b,sky.id)).toBe(true)
    expect(crossesVoid({...a,x:x*(4+1.875e-6)},q,b,sky.id)).toBe(false)
  }
})

it('開場的四條 3 m 測線逐向自然落地；上下路保留到第 42 秒才關閉', () => {
  expect(skyCrossings(sky.stages[0]!)).toEqual([
    {a:{x:-4.5,y:0}, b:{x:-1.5,y:0}}, {a:{x:1.5,y:0}, b:{x:4.5,y:0}},
    {a:{x:-1.5,y:-4.9}, b:{x:1.5,y:-4.9}}, {a:{x:-1.5,y:4.9}, b:{x:1.5,y:4.9}},
  ])
  for (const size of sky.stages) {
    const lanes = skyCrossings(size)
    expect(lanes).toHaveLength(size.tick === 2520 ? 2 : 4)
    for (const {a,b} of lanes) for (const [start,end] of [[a,b],[b,a]] as const) {
      expect(crossesVoid(start,end,size,sky.id)).toBe(true)
      const n = dash(at('sky-1',size.tick,start),unit(sub(end,start)),'safe')
      expect(dist(n.players[0].pos,end)).toBeLessThan(1e-9)
    }
  }
})

it('同樣的跨線如果只用步行，每一段都會在踏離起點那一岸時失足', () => {
  for (const size of sky.stages) for (const {a,b} of skyCrossings(size)) {
    for (const [start,end] of [[a,b],[b,a]] as const) {
      const move = unit(sub(end,start))
      let s = at('sky-1',size.tick,start)
      while (!s.result && s.tick<size.tick+20) {
        const next = step(s,{A:{move}})
        s = next.state
        if (s.result) expect(next.events).toContainEqual({type:'death',id:'A',cause:'fall',fallKind:'walk'})
      }
      expect(s.result?.reason).toBe('fall')
      expect(dist(start,s.players[0].pos)).toBeLessThan(0.6)
    }
  }
})

it('五段都能上中島，等待原有 150 刻冷卻再去對岸，末圈亦來得及', () => {
  for (const size of sky.stages) for (const side of [-1,1]) {
    const dir = scale(east,side)
    let s = dash(at('sky-1',size.tick,scale(east,-4.5*side)),dir,'safe')
    const target = scale(east,1.5*side)
    while (s.tick < size.tick + 150) {
      const p = s.players[0], d = dist(target,p.pos)
      expect(skyRegion(p.pos)).toBe('center')
      expect(canStart(p,'dash')).toBe(false)
      s = step(s,d > 0.01 ? {A:{move:scale(unit(sub(target,p.pos)), Math.min(1,d*6))}} : {}).state
    }
    const end = dash(s,dir,'safe')
    expect(skyRegion(end.players[0].pos)).toBe(side===1 ? 'right' : 'left')
    expect(end.tick).toBe(size.tick + 162)
  }
})

it('提早 0.8 m 用完 0.30 m 容錯，再多一微米就失足；偏斜會錯過對岸', () => {
  for (const {a,b} of skyCrossings(sky.stages[0]!)) for (const side of [-1,1]) {
    const dir = scale(east,side), start = side === 1 ? a : b
    for (const [early,how] of [[0.49,'safe'],[0.51,'fix'],[0.8,'fix'],[0.800001,'fall']] as const) {
      dash(at('sky-1',0,add(start,dir,-early)),dir,how)
    }
  }
  for (const [dy,how] of [[-0.25,'safe'],[-0.5,'fall'],[0.4,'fix'],[0.5,'fall']] as const) {
    dash(at('sky-1',0,{x:-1.5,y:4.9}),unit({x:1,y:dy}),how)
  }
})

it('落鏢按真實斜岸垂足回岸，半轉後仍可拾取；縮圈切除端路後回中島', () => {
  const first = sky.stages[0]!, last = sky.stages.at(-1)!
  for (const sx of [-1,1]) for (const sy of [-1,1]) {
    const edge = {x:2.5*sx,y:3*sy}, normal = {x:-8*sx/17,y:-15*sy/17}
    const atLimit = add(edge,normal,0.64), over = add(edge,normal,0.65)
    expect(recoveryPath(atLimit,first,sky.id)).toBeNull()
    const path = recoveryPath(over,first,sky.id)
    expect(path).toHaveLength(2)
    expect(dist(path!.at(-1)!,edge)).toBeLessThan(1e-9)
    expect(canPickUp(edge,atLimit,'terrain-2',sky.id)).toBe(true)
    expect(nearestStand({x:1.5*sx,y:4.9*sy},last,sky.id)).toEqual({x:1.5*sx,y:1.5*sy})
  }
  expect(skyFaces(last)).toHaveLength(3)
})

it('三坑祭壇只換坑位，兩柱與切角不變；可通過柱坑間，也能橫跨、斜衝和失足', () => {
  const original = getTerrain('altar-1'), size = altar.stages[0]!
  for (const key of ['stages','walls','duel','royale','seats'] as const) expect(altar[key]).toEqual(original[key])
  expect(altar.holes).toHaveLength(3)
  for (const [i,h] of altar.holes.entries()) {
    const x = (i-1)*3.85, y = (1-i)*2.35
    expect((h.left+h.right)/2).toBeCloseTo(x,10)
    expect((h.top+h.bottom)/2).toBeCloseTo(y,10)
    expect(h.right-h.left).toBeCloseTo(2.1,10)
    expect(h.bottom-h.top).toBeCloseTo(2.1,10)
    for (const sign of [-1,1]) dash(at('altar-3',0,{x:x-sign*1.5,y}),scale(east,sign),'safe')
  }
  for (const sign of [-1,1]) for (let i=12; i<=64; i++) {
    expect(canStand({x:i*sign/10,y:0},size,altar.id)).toBe(true)
  }
  for (const [distance,how] of [[1.05,'safe'],[1.2,'fix'],[1.5,'fall']] as const) {
    dash(at('altar-3',0,{x:-distance,y:-distance}),unit({x:1,y:1}),how)
  }
})

it('三坑祭壇五段都能從中坑兩側雙向步行穿過場地', () => {
  for (const size of altar.stages) for (const y of [-1.16,1.16]) for (const side of [-1,1]) {
    const limit = size.x-0.5
    let s = at('altar-3',size.tick,{x:-limit*side,y})
    while (!s.result && s.tick<size.tick+240 && s.players[0].pos.x*side<limit) {
      s = step(s,{A:{move:scale(east,side)}}).state
      expect(s.players[0].pos.y).toBe(y)
    }
    expect(s.result).toBeNull()
    expect(s.players[0].pos.x*side).toBeGreaterThanOrEqual(limit)
  }
})
