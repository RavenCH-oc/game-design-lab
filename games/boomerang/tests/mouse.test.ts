import { expect, it } from 'vitest'
import { unit } from '../core/geometry.ts'
import { worldPoint } from '../ui/projection.ts'
import { assign } from '../ui/bindings.ts'
import { recorder } from './guide-canvas.ts'

it('滑鼠中鍵與左鍵分別綁定逐軸移動，拖出畫布後仍能個別放開',()=>{
  const { input, mouseButton, camera } = recorder()
  expect(assign(input.bindings,'left','Mouse0')).toBe(true)
  expect(assign(input.bindings,'up','Mouse1')).toBe(true)
  mouseButton('down',1,4)
  expect(input.consume().move).toMatchObject({x:0,y:-1})
  mouseButton('move',0,5)
  const diagonal = input.consume().move!
  const expected = unit(worldPoint(camera,{x:-1,y:-1},true))
  expect(diagonal.x).toBeCloseTo(expected.x,9)
  expect(diagonal.y).toBeCloseTo(expected.y,9)
  mouseButton('move',1,1,false)
  expect(input.consume().move).toMatchObject({x:-1,y:0})
  mouseButton('up',0,0,false)
  expect(input.consume().move).toMatchObject({x:0,y:0})
})

it('遺漏中間的放開時，最後一次全放清掉移動，不放掉鍵盤方向',()=>{
  const { input, mouseButton, key } = recorder()
  assign(input.bindings,'left','Mouse0')
  key('KeyW')
  mouseButton('down',0,1)
  mouseButton('move',2,3)
  expect(input.consume().action?.kind).toBe('slash')
  mouseButton('up',2,0,false)
  const move=input.consume()
  expect(move.move).toMatchObject({x:0,y:-1})
  expect(move.action).toBeUndefined()
})

it('指定衝刺綁在第二鍵，放開當刻只送一次，也不重送尚未放開的第一鍵',()=>{
  const { input, mouseButton } = recorder()
  assign(input.bindings,'up','Mouse1')
  assign(input.bindings,'direct','Mouse2')
  mouseButton('down',1,4)
  mouseButton('move',2,6)
  expect(input.consume().action).toBeUndefined()
  mouseButton('move',2,4)
  expect(input.consume().action?.kind).toBe('dash')
  expect(input.consume().move?.y).toBe(-1)
  mouseButton('up',1,0)
  expect(input.consume().action).toBeUndefined()
})
