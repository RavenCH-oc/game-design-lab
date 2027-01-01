import { expect,it } from 'vitest'
import { createState,snapshot } from '../index.ts'
import { battleFit } from '../ui/projection.ts'
import { redraw } from '../ui/redraw.ts'

const frame = snapshot(createState(33))
const camera = battleFit({x:0,y:52,width:800,height:260},true,false)

it('局前預覽限制繪製頻率，逐刻回看不重畫，實戰每幀照常處理',()=>{
  for (const fps of [30,60,75,90,120,144,165,240]) {
    for (const mode of ['live','preview','review'] as const) {
      const paint = redraw()
      let frames=0
      for (let n=0;n<fps*3;n++) frames+=Number(paint(mode,frame,camera,1,Math.round(n*10000/fps)/10))
      expect(frames).toBe(mode==='live'?fps*3:mode==='review'?1:90)
    }
  }
})

it('候場及結算保留首秒動畫，穩定後限頻，換局勢、鏡頭、渲染器及立即再戰都不等排程',()=>{
  for (const fps of [30,60,75,90,120,144,165,240]) {
    const paint=redraw()
    let drawn=0
    for (let n=0;n<fps*4;n++) {
      const visible=paint('idle',frame,camera,1,n*1000/fps)
      if (n<fps) expect(visible).toBe(true)
      else drawn+=Number(visible)
    }
    expect(Math.abs(drawn-90)).toBeLessThanOrEqual(1)
    expect(paint('idle',frame,camera,1,4500)).toBe(true)
    expect(paint('idle',frame,camera,1,4501)).toBe(false)
    const changed=snapshot(frame)
    expect(paint('idle',changed,camera,1,4502)).toBe(true)
    expect(paint('idle',changed,camera,1,4503)).toBe(true)
    expect(paint('idle',changed,camera,1,5700)).toBe(true)
    expect(paint('idle',changed,camera,1,5701)).toBe(false)
    expect(paint('idle',changed,camera,0,5702)).toBe(true)
    expect(paint('idle',changed,camera,0,6900)).toBe(true)
    expect(paint('idle',changed,{...camera},0,6901)).toBe(true)
    for(let n=0;n<120;n++) expect(paint('live',changed,camera,0,6902+n)).toBe(true)
  }
})

it('換角、改畫幅、WebGL 遺失與重建、開始實戰、進出回看立即畫新幀',()=>{
  const draw=redraw()
  expect(draw('preview',frame,camera,1,0)).toBe(true)
  expect(draw('preview',frame,camera,1,1)).toBe(false)
  const next=snapshot(frame)
  expect(draw('preview',next,camera,1,2)).toBe(true)
  expect(draw('review',next,camera,1,3)).toBe(true)
  expect(draw('review',next,camera,1,1000)).toBe(false)
  const resize={...camera}
  expect(draw('review',next,resize,1,1001)).toBe(true)
  expect(draw('review',next,resize,0,1002)).toBe(true)
  expect(draw('review',next,resize,2,1003)).toBe(true)
  expect(draw('review',frame,resize,2,1004)).toBe(true)
  expect(draw('live',frame,resize,2,1005)).toBe(true)
  expect(draw('review',frame,resize,2,1006)).toBe(true)
  expect(draw('preview',frame,resize,2,1007)).toBe(true)
  expect(draw('preview',frame,resize,2,10000)).toBe(true)
  expect(draw('preview',frame,resize,2,10002)).toBe(false)
})
