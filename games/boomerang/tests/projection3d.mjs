// 用真正的 Three.js 矩陣驗證 CSS 投影，包含不等比畫幅及渲染緩衝區取整。
import { Vector3 } from 'three'
import { battleFit, screenPoint, worldPoint } from '../ui/projection.ts'
import { frameCamera, orthographic, raiseOnRay } from '../ui/ortho.mjs'
import { mapIds, getMap } from '../index.ts'

export function projected(axes,w,h) {
  const lens = orthographic()
  frameCamera(lens,axes,{w,h})
  return (p, lift = 0, height = 0) => {
    const v = new Vector3(p.x,height,p.y)
    if (lift) raiseOnRay(v,p,lift,axes)
    v.project(lens)
    return {x:(1+v.x)*w/2,y:(1-v.y)*h/2}
  }
}

export function projectionMatrix() {
  let maxCssError=0, maxInverse=0, samples=0, screens=0
  const points = mapIds.flatMap(id=>getMap(id).pillars)
  for (let x=-9;x<=9;x+=.25) for (let y=-6;y<=6;y+=.25) points.push({x,y})
  for (const [w,h,x,y,margin,base,touch] of [
    [360,740,7,95,7,174,true],[360,740,7,117,7,174,true],
    [800,360,119,6,223,8,true],[844,390,125,6,229,8,true],
    [820,610,7,54,55,179,true],[320,568,7,95,7,143,true],
    [1280,720,24,82,24,82,false],[1440,900,24,112,24,82,false],
    [2560,1440,24,82,24,82,false],[1920,1080,24,69,24,135,false],
  ]) {
    const axes=battleFit({x,y,width:w-x-margin,height:h-y-base},touch,h>w)
    const frame=projected(axes,w,h)
    for (const dpr of [1,1.25,2,3]) for (const high of [false,true]) {
      const scale=Math.min(dpr,high?2:1,Math.sqrt((high?3200000:960000)/(w*h)))
      const sw=Math.round(w*scale),sh=Math.round(h*scale)
      screens++
      for (const point of points) for (const height of [0,.19]) {
        const image=frame(point,height)
        const css={ x:(image.x/w*sw)*w/sw, y:(image.y/h*sh)*h/sh }
        const overlay=screenPoint(axes,point)
        const back=worldPoint(axes,css)
        maxCssError=Math.max(maxCssError,Math.hypot(css.x-overlay.x,css.y-overlay.y))
        maxInverse=Math.max(maxInverse,Math.hypot(back.x-point.x,back.y-point.y))
        samples++
      }
    }
  }
  return {maxCssError,maxInverse,samples,screens}
}
