// 只檢查視覺模型。若能找到一個方向使兩側所有頂點分開，整片三角網格也不會相交。
import { writeFile } from 'node:fs/promises'
import { Matrix4, REVISION, Vector3 } from 'three'
import { createActor } from '../cast/actors.mjs'
import { motions } from '../cast/motions.mjs'
import { gameInfo } from '../core/config.ts'
import { actorIds } from '../roster.ts'

const directions = 220
const clearance = .002
const progressDivisions = 12, phases = 24, offset = [.058,-.119,.073]
// 踢中和撿鏢可能在同一刻。圖鑑的空手踢以外，另驗證實戰持鏢收勢。
const pickup = process.argv.includes('--pickup')
const rows = []
const v = new Vector3()
function separatesFrom(mesh, points) {
  const pos = mesh.geometry.getAttribute('position')
  const basis = Array.from({length:directions},(_,i) => {
    const y = 1-2*i/(directions-1)
    const r = Math.sqrt(1-y*y), a = Math.PI*(3-Math.sqrt(5))*i
    const normal = new Vector3(r*Math.cos(a),y,r*Math.sin(a))
    let edge = -Infinity
    for (let j=0; j<pos.count; j++) edge = Math.max(edge,normal.dot(v.fromBufferAttribute(pos,j)))
    return {normal,edge:edge+clearance}
  })
  const m = new Matrix4()
  const vertices = Array.from({length:points.count},() => new Vector3())
  return blade => {
    m.copy(mesh.matrixWorld).invert().multiply(blade.matrixWorld)
    for (let i=0; i<vertices.length; i++) vertices[i].fromBufferAttribute(points,i).applyMatrix4(m)
    for (const {normal,edge} of basis) {
      if (vertices.every(p => normal.dot(p) > edge)) return true
    }
    return false
  }
}

let frames = 0, failures = 0, fixed = 0
for (const id of actorIds) {
  const actor = createActor(id)
  const shape = name => actor.root.getObjectByName(name).children.find(n=>n.isMesh)
  const blade = shape('Held')
  const grip = actor.root.getObjectByName('Grip')
  const points = blade.geometry.getAttribute('position')
  const face = separatesFrom(shape('Head'),points)
  const chest = separatesFrom(shape('Spine'),points)
  function probe() {
    const head = face(blade), body = chest(blade)
    return head ? (body ? '.' : 's') : (body ? 'h' : 'b')
  }
  for (const [key,motion] of Object.entries(motions)) {
    if (pickup ? key !== 'kick' : motion.empty) continue
    const kinds = ['throw','catch','slash','parry'].includes(key) ? [false,true] : [false]
    for (const moving of kinds) {
      const period = moving || key === 'run' ? motions.run : key === 'win' ? motions.win : motions.idle
      const record = { id,key,moving,ticks:period.ticks,fixed:{},dynamic:{} }
      let count = 0, baseline = 0
      for (let p=0; p<=progressDivisions; p++) {
        let previous = '', current = ''
        for (let i=0; i<phases; i++) {
          actor.pose(key,p/progressDivisions,i/phases*period.ticks/gameInfo.hz,true,moving)
          actor.root.updateMatrixWorld()
          const a = probe()
          current += a
          if (a !== '.') count++
          // 同一幀固定在第一版拳套握點，身體、手臂角度與鏢的轉向都保持相同。
          grip.position.fromArray(offset)
          grip.updateMatrixWorld()
          const b = probe()
          previous += b
          if (b !== '.') baseline++
          frames++
        }
        if (/[^.]/.test(previous)) record.fixed[p] = previous
        if (/[^.]/.test(current)) record.dynamic[p] = current
      }
      rows.push(record)
      if (process.argv.includes('--detail') || count) {
        console.log(id,key,moving ? '移動' : '標準','未通過',baseline,'→',count)
      }
      fixed += baseline
      failures += count
    }
  }
  actor.dispose()
}
console.log('持鏢姿勢',frames,'組，固定握點未通過',fixed,'組，動態握點未通過',failures,'組')
if (process.argv.includes('--write')) {
  const report = {
    schema:1, gameVersion:gameInfo.version, threeRevision:REVISION,
    hz:gameInfo.hz, directions, clearance, offset, progressDivisions, phases,
    frames, fixedMisses:fixed, dynamicMisses:failures, rows,
  }
  await writeFile(new URL(pickup?'../trials/cast/clearance-pickup.json':'../trials/cast/clearance.json',import.meta.url),JSON.stringify(report,null,2)+'\n')
}
if (failures) process.exitCode = 1
