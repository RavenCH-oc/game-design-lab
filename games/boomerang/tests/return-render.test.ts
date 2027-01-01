import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { it } from 'vitest'
import { bounds, getTerrain, ground, newTerrainIds, preview, warning, type Stage, type Terrain, type Vec } from '../index.ts'
import { dist } from '../core/geometry.ts'
import { skyCrossings } from '../core/sky.ts'
import { createTerrainScene } from '../scenery/terrain.mjs'
import { flatTerrain } from '../scenery/terrain-flat.ts'
import { surface, tones, warningFaces } from '../scenery/terrain-shape.ts'
import { buildReturnExample, buildTerrainExample } from '../ui/terrain-example.ts'
import { rematch } from '../ui/terrain-menu.ts'

// 獨立算五段面積。浮空島是外框扣掉兩側空隙，加回 4×3 中島。
// 空隙第一象限在 y=0～2.2 寬 4、2.2～3.8 平均寬 2.5，其餘寬 1。
// 祭壇先扣外框四角與三個 2.1² 坑，末兩段各補回側坑與切角重疊的三角形。
const areas={
  'sky-1':[168,121.6,88.2,63.42,22.25],
  'altar-3':[179.65,125.25,95.49,59.8725,40.54],
}

function flat(map:Terrain,stage:Stage,next?:Stage) {
  const lines=new Map<string,Vec[][]>()
  let faces:Vec[][]=[]
  const ctx={
    fillStyle:'',
    beginPath(){ faces=[] },
    moveTo(x:number,y:number){ faces.push([{x,y}]) },
    lineTo(x:number,y:number){ faces.at(-1)!.push({x,y}) },
    closePath(){},
    fill(){ lines.set(this.fillStyle,faces) },
  }
  flatTerrain(ctx as CanvasRenderingContext2D,map,stage,next)
  return lines
}

type Root=ReturnType<typeof createTerrainScene>['root']
function triangles(root:Root,map:Terrain,size:Stage,safe?:Stage) {
  const part=root.getObjectByName(safe?'warning':'deck')
  assert.ok(part?.isMesh)
  const points=part.geometry.getAttribute('position').array
  let area=0, arrows=0
  for (let i=0;i<points.length;i+=9) {
    const h=points[i+1]!
    if (h<0 || points[i+4]!<0 || points[i+7]!<0) continue
    const x=points[i]!, y=points[i+2]!, u=points[i+3]!, v=points[i+5]!, a=points[i+6]!, b=points[i+8]!
    const delta=((v-y)*(a-x)-(u-x)*(b-y))/2
    assert.ok(delta>0,'地面與標記不能有退化或向下的三角形')
    if (safe || h===0) area+=delta
    if (Math.abs(h-.0015)<1e-6) arrows++
    for (const [m,n] of [[x,y],[u,v],[a,b]] as const) {
      // Float32 頂點向三角形內移，以免把物理邊界上的尾差當成錯誤。
      const p={x:.91*m+.03*(x+u+a),y:.91*n+.03*(y+v+b)}
      assert.ok(ground(p,size,map.id) && !(safe && ground(p,safe,map.id)),'畫面超出物理邊界 '+JSON.stringify({size,p}))
    }
  }
  return {area,arrows}
}

for (const id of newTerrainIds) {
  const map=getTerrain(id)
  it(map.name+'逐段驗證 3D 高低及 2D 的岸線、縮圈面積、可跨提示與倒帶',()=>{
    for (const quality of ['low','high'] as const) {
      const scene=createTerrainScene(map,quality)
      const released=new Map<object,number>()
      const ticks=map.stages.flatMap((size,i)=>{
        const to=map.stages[i+1]
        return to ? [size.tick,to.tick-121,to.tick-120,to.tick-1] : [size.tick]
      })
      for (const t of [...ticks,...ticks.slice().reverse()]) {
        const size=bounds(t,id), next=warning(t,id), i=map.stages.indexOf(size)
        const shape=surface(size,map.holes,id,next)
        const painted=flat(map,size,next)
        for (const key of ['floor','grid','rail','edge','crossing'] as const) {
          const paths=key==='floor'?shape.faces:key==='crossing'?shape.marks:shape[key]
          assert.deepEqual(painted.get(tones[key])??[],paths)
        }
        for (const {a,b} of shape.shore) {
          const mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2}, k=.0001/dist(a,b)
          const side=(d:number)=>({x:mid.x+(a.y-b.y)*d,y:mid.y+(b.x-a.x)*d})
          assert.ok(ground(side(k),size,id) && !ground(side(-k),size,id),'相鄰的地面不能有內部岸線')
        }
        scene.update(size,next,[],t/60,false)
        const {area,arrows}=triangles(scene.root,map,size)
        assert.ok(Math.abs(area-areas[id][i]!)<.00005)
        assert.equal(arrows,shape.marks.length*2)
        if (next) {
          assert.deepEqual(painted.get(tones.alert+'c9'),warningFaces(shape.faces,next))
          const delta=areas[id][i]!-areas[id][i+1]!
          assert.ok(Math.abs(triangles(scene.root,map,size,next).area-delta)<.00005)
        } else {
          assert.equal(scene.root.getObjectByName('warning'),undefined)
          assert.equal(painted.has(tones.alert+'c9'),false)
        }
        if (id==='sky-1') {
          assert.equal(scene.root.getObjectByName('bases'),undefined)
          const safe=next??size, routes=skyCrossings(safe)
          assert.equal(routes.length,safe===map.stages.at(-1)?2:4)
          assert.equal(shape.marks.length,4*routes.length)
          for (const p of shape.marks.flat()) assert.ok(ground(p,safe,id),'不可把箭頭留在預警區')
          for (const {a,b} of routes) for (const [from,to] of [[a,b],[b,a]] as const) {
            const x=(to.x-from.x)/3
            const tip={x:from.x+.25*x,y:from.y}
            assert.ok(shape.marks.some(poly=>poly.some(p=>dist(tip,p)<1e-8)),'箭頭指向可跨缺口')
            const end=preview(from,{x,y:0},t,id)
            assert.equal(end.how,'safe')
            assert.ok(dist(end.pos,to)<1e-8)
          }
        } else assert.equal(arrows,0)
        scene.root.traverse(node=>{
          if (node.isMesh && !released.has(node.geometry)) {
            const geometry=node.geometry
            released.set(geometry,0)
            geometry.addEventListener('dispose',()=>released.set(geometry,released.get(geometry)!+1))
          }
        })
      }
      scene.dispose()
      scene.dispose()
      assert.deepEqual(new Set(released.values()),new Set([1]))
    }
  })
}

it('兩份雙橋四人戰例各自驗證版本與結局，倒帶能還原有傷回程，拒絕錯配',()=>{
  for (const counter of [false,true]) {
    const name=counter?'counter':'kick'
    const record=JSON.parse(readFileSync(new URL('../trials/return/combat/'+name+'.json',import.meta.url),'utf8'))
    const clip=buildReturnExample(record,counter)
    assert.equal(clip.first,0)
    assert.equal(clip.last,counter?275:289)
    assert.equal(clip.at(clip.last).view.result?.winner,counter?'B':'A')
    assert.ok(clip.at(266).view.players[0].blade.harmless)
    assert.equal(clip.at(265).view.players[0].blade.harmless,undefined)
    assert.equal(clip.at(265).view.players[0].blade.phase,'back')
    assert.throws(()=>buildReturnExample(record,!counter))
    assert.throws(()=>buildReturnExample({...record,seed:42},counter))
    assert.throws(()=>buildReturnExample({...record,hitRule:'drop'},counter))
    assert.throws(()=>buildTerrainExample(record,'bridges-1',counter))
  }
})

it('換種子再戰保留新圖、難度、席數及四人規則，同種子再戰不遞增',()=>{
  for (const id of newTerrainIds) for (const hitRule of ['drop','return'] as const) {
    const choice={id,seats:4,level:'master',seed:0xffffffff,hitRule,roll:false} as const
    assert.deepEqual(rematch(choice),choice)
    assert.deepEqual(rematch({...choice,roll:true}),{...choice,roll:true,seed:0})
  }
})
