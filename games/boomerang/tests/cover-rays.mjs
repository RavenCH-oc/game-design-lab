// 只測遊戲使用的實體柱。Raycaster 會忽略材質透明度，所以遮住的幾何和淡化程度分開記錄。
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { Raycaster, Vector3 } from 'three'
import { createState, getMap, mapIds, settings as c } from '../index.ts'
import { createIsland } from '../scenery/island.mjs'
import { pitch, raiseOnRay } from '../ui/ortho.mjs'
import { coverPoints } from '../ui/projection.ts'
import { thrown } from './cover-fixtures.mjs'

const data=['map,pillar,quality,portrait,pitch,angle,phase,intersect,before,after']
const summary={lanes:0,covered:0,before:0,after:0,worst:0}
const first=c.stages[0]
for (const [portrait,tilt] of [[false,.74],[true,1/.84],[false,.70],[false,.98]]) {
  const axes={portrait,tilt},s=pitch(axes),cos=Math.sqrt(1-s*s)
  const dir=new Vector3(portrait?-cos:0,s,portrait?0:cos)
  const point=new Vector3(), origin=new Vector3()
  const raycaster=new Raycaster(origin,dir.clone().negate(),0,20)
  const occluded=(tower,x=0,z=0)=>{
    origin.copy(point)
    origin.x+=x
    origin.z+=z
    origin.addScaledVector(dir,20)
    raycaster.set(origin,raycaster.ray.direction)
    return raycaster.intersectObject(tower,true).length>0
  }
  for (const id of mapIds) for (const quality of ['high','low']) {
    const map=getMap(id), island=createIsland(map,quality)
    const towers=island.root.children.filter(n=>n.name==='cover')
    const players=createState(1,'duel','C150',id).players
    const update=targets=>{
      island.update(first,undefined,targets,0,portrait,s)
      island.root.updateMatrixWorld(true)
    }
    if (id==='harbor-1' && (tilt===.74 || portrait)) {
      const {events}=thrown(portrait)
      const [tick,,self]=events.find(([,list])=>list.some(e=>e.type==='wall'))
      assert.equal(self.blade.phase,'down')
      const targets=[self,players[1]]
      const tower=towers[0], shell=tower.getObjectByName('pillar')
      raiseOnRay(point,self.blade.pos,.21,axes)
      update(targets.map(p=>p.pos))
      let count=0,blocked=0
      for(let i=-6;i<=6;i++) for(let j=-6;j<=6;j++) if (i*i+j*j<=36) {
        count++
        if(occluded(tower,.07*i,.07*j)) blocked++
      }
      assert.equal(blocked,count)
      assert.equal(shell.material.opacity,1)
      update(coverPoints(axes,targets,tick,{}))
      console.log(portrait?'直式':'橫式',quality,tick,blocked+'/'+count,'→',shell.material.opacity)
      assert.ok(shell.material.opacity<.2)
      update(coverPoints(axes,players,tick,{}))
      assert.equal(shell.material.opacity,1)
    }
    for(const [index,center] of map.pillars.entries()) {
      const tower=towers[index], shell=tower.getObjectByName('pillar')
      update(players.map(p=>p.pos))
      const before=shell.material.opacity
      // 每隔 5 度放置一支鏢，在核心剛好撞柱的位置向鏡頭投射一條中心射線。
      for(let i=0;i<72;i++) {
        const angle=i*Math.PI/36
        const dist=c.pillar+c.blade
        const pos={x:center.x+dist*Math.cos(angle),y:center.y+dist*Math.sin(angle)}
        const self=players[0]
        for(const phase of ['out','down']) {
          const blade={...self.blade,phase,pos}
          raiseOnRay(point,pos,phase==='down'?.21:.19,axes)
          summary.lanes++
          const hit=occluded(tower)
          update(coverPoints(axes,[{...self,blade},players[1]],0,{}))
          const opacity=shell.material.opacity
          data.push([id,index,quality,portrait,s,i*5,phase,Number(hit),before,opacity].join(','))
          if (!hit) continue
          summary.covered++
          if (before>=.5) summary.before++
          if (opacity>=.5) summary.after++
          summary.worst=Math.max(summary.worst,opacity)
        }
      }
    }
    island.dispose()
  }
}
console.log(summary)
assert.ok(summary.covered>0 && summary.before>0)
assert.equal(summary.after,0)
writeFileSync(new URL('../trials/arena/cover-rays.csv.gz',import.meta.url),gzipSync(data.join('\n')+'\n',{level:9}))
