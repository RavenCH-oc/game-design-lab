import { afterEach, expect, it, vi } from 'vitest'
import { onTap } from '../ui/input.ts'

afterEach(()=>vi.unstubAllGlobals())

function fixture() {
  const run=vi.fn()
  const child={}
  const button={addEventListener:vi.fn(),contains:(e:unknown)=>e===child} as unknown as HTMLButtonElement
  vi.stubGlobal('document',{elementFromPoint:(x:number)=>x<45?child:null})
  onTap(button,run)
  const event=(clientX=16,pointerId=1,pointerType='touch')=>({pointerId,clientX,clientY:12,pointerType} as PointerEvent)
  const down=(x?:number,id?:number,type?:string)=>button.onpointerdown!(event(x,id,type))
  const move=(x:number,id?:number)=>button.onpointermove!(event(x,id))
  const up=(x?:number,id?:number)=>button.onpointerup!(event(x,id))
  const cancel=()=>button.onpointercancel!(event())
  const click=(detail:number)=>button.onclick!({detail} as PointerEvent)
  return {down,move,up,cancel,click,run}
}

it('觸控只靠按下和放開即可切換一次，補送 click 不重複，鍵盤或新滑鼠點擊仍可用',()=>{
  const {down,up,click,run}=fixture()
  down()
  up(26)
  expect(run).toHaveBeenCalledTimes(1)
  click(1)
  expect(run).toHaveBeenCalledTimes(1)
  down()
  up()
  click(2)
  expect(run).toHaveBeenCalledTimes(2)
  click(0)
  down(8,7,'mouse')
  click(1)
  expect(run).toHaveBeenCalledTimes(4)
})

it('手指拖出去又回來、在外面鬆手、換指放開、作業系統取消，都不會切換',()=>{
  const {down,move,up,cancel,click,run}=fixture()
  down()
  move(50)
  move(16)
  up()
  click(1)
  down(42)
  up(48)
  down()
  up(30)
  down()
  up(16,2)
  cancel()
  up()
  expect(run).not.toHaveBeenCalled()
})
