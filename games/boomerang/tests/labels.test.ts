import { expect, it } from 'vitest'
import { separate, type Label } from '../ui/labels.ts'
import { battleFit, screenPoint } from '../ui/projection.ts'

const camera = battleFit({ x:10,y:10,width:1260,height:510 },false,false)
const z = camera.zoom
function tag(kind: Label['kind'],x:number,y:number,width:number,anchor:number): Label {
  return { text:kind,color:'white',x,y,width,height:16,kind,at:{ x,y:anchor } }
}

it('一般標籤保持原座標，子像素不取整，瞄準文字也保留垂線',()=>{
  const normal = [tag('actor',188.46,90.5,36,148),tag('blade',432.2,184.38,32,212)]
  const before=structuredClone(normal)
  separate(normal,camera,true)
  for (const [i,p] of normal.entries()) expect([p.x,p.y]).toEqual([before[i]!.x,before[i]!.y])
  const pile = [tag('guide',400,135,82,161),tag('actor',400,135,38,181),tag('actor',401,135,38,184)]
  separate(pile,camera,true)
  expect(pile.map(p=>p.kind)).toEqual(['guide','actor','actor'])
  expect(pile.map(p=>p.x)).toEqual([400,400,401])
  expect(new Set(pile.map(p=>p.y))).toHaveLength(3)
})

it('撞到場上界時能往下找空位，不隱藏或跑出可用區',()=>{
  const top = camera.area.y+18
  const pile = Array.from({length:4},()=>tag('actor',160,top,36,top+60))
  separate(pile,camera,true)
  expect(pile.map(p=>p.y)).toEqual([top,top+19,top+38,top+57])
})

it('晴帆港近身反例，武器提示不能挪到另一角色頭頂',()=>{
  const pile = [
    tag('actor',435.9,185.6,32,185.6+1.34*z),
    tag('actor',425.0,263.4,46.7,263.4+1.34*z),
    tag('blade',439,270,30.7,270+0.56*z),
  ]
  const p = pile[2]!
  const anchor = {...p.at}
  separate(pile,camera,true)
  expect(p.at).toEqual(anchor)
  expect(Math.hypot(p.x-anchor.x,p.y-p.height/2-anchor.y)).toBeLessThan(z+5)
  expect(p.side).toBe(1)
})

it('四名角色與四把鏢、瞄準文字擠在同一列，原順序與座標仍能重現',()=>{
  const marks = Array.from({length:9},(_,i)=>tag(i===8?'guide':i%2?'blade':'actor',340,240,40,279))
  const second = structuredClone(marks)
  separate(marks,camera,false)
  separate(second,camera,false)
  expect(marks).toEqual(second)
  for (const [i,p] of marks.entries()) for (const q of marks.slice(i+1)) {
    expect(Math.abs(p.y-q.y)>=16 || Math.abs(p.x-q.x)>=40).toBe(true)
  }
})

it('直式上緣停鏢及極靠外的去回程不侵入 HUD，原垂線保留',()=>{
  const cam=battleFit({x:7,y:95,width:346,height:468.2},true,true)
  for (const depth of [true,false]) for (const lateral of [3.25,4]) for (const distance of [12,15.6]) {
    const a=screenPoint(cam,{x:4.8,y:lateral}), b=screenPoint(cam,{x:distance,y:4})
    const h=a.y-.23*cam.zoom*cam.tilt
    const name=tag('actor',a.x,h-(depth?1.24:.88)*cam.zoom,11,h)
    const blade=tag('flight',b.x,b.y+.56*cam.zoom+11,11,b.y)
    name.height=blade.height=11
    separate([name,blade],cam,depth)
    expect(blade.x).toBe(b.x)
    expect(blade.y).toBe(108)
  }
})

it('近身時，自己的名字不會蓋住前後兩個人的頭',()=>{
  for (const portrait of [true,false]) for (const depth of [true,false]) {
    const box=portrait?{x:7,y:95,width:346,height:468.2}:{x:15,y:95,width:1250,height:580}
    const cam=battleFit(box,portrait,portrait)
    const above=depth?(portrait?1.24:1.34):.88
    const pair=[{x:0,y:0},portrait?{x:1.15,y:0}:{x:0,y:-1.45}].map((pos,i)=>{
      const foot=screenPoint(cam,pos)
      const y=foot.y-.23*cam.tilt*cam.zoom
      const item=tag('actor',foot.x,y-above*cam.zoom,(portrait?11:16)*(i+1),y)
      item.height=portrait?11:16
      return item
    })
    separate(pair,cam,depth)
    for (const p of pair) {
      expect(p.x).toBe(p.at.x)
      for (const q of pair) {
        const center=q.at.y-(depth ? .50*cam.zoom : 0)
        expect(Math.abs(p.y-p.height/2-center)).toBeGreaterThanOrEqual(.38*cam.zoom+p.height/2)
      }
    }
  }
})

it('貼住晴帆港燈塔時，撞柱文字沿原垂線避開本人與撞點，不移動名字',()=>{
  for (const portrait of [false,true]) for (const depth of [false,true]) {
    const box=portrait?{x:7,y:95,width:346,height:468.2}:{x:119,y:6,width:458,height:346}
    const cam=battleFit(box,true,portrait), zoom=cam.zoom
    const foot=screenPoint(cam,{x:-4.76,y:0}), tip=screenPoint(cam,{x:-4.53,y:0})
    const anchor=foot.y-.23*cam.tilt*zoom
    const name=tag('actor',foot.x,anchor-(depth?(portrait?1.24:1.34):.88)*zoom,11,anchor)
    const guide=tag('guide',tip.x,tip.y-.55*zoom,22,tip.y)
    name.height=guide.height=11
    const start=name.y
    separate([guide,name],cam,depth)
    expect(name.y).toBe(start)
    expect(guide.x).toBe(tip.x)
    expect(guide.at).toEqual(tip)
    expect(guide.y-guide.height).toBeGreaterThanOrEqual(tip.y+.34*zoom)
    expect(guide.y-guide.height).toBeGreaterThanOrEqual(anchor+(0.38-(depth ? 0.5 : 0))*zoom)
  }
})

it('反覆瞄準時，不為了給提示讓位而移動去程鏢或落鏢的字',()=>{
  for (const kind of ['flight','blade'] as const) {
    const make=()=>tag(kind,640,265,36,265+.56*z)
    const alone=make(), together=make(), guide=tag('guide',640,265,38,265+.55*z)
    separate([alone],camera,true)
    separate([guide,together],camera,true)
    expect(together).toEqual(alone)
    expect(guide.x).toBe(640)
    expect(Math.abs(guide.y-alone.y)).toBeGreaterThanOrEqual(19)
  }
})
