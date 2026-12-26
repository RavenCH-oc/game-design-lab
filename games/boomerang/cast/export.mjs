// 只在開發時執行。輸出標準 GLB，遊戲實際上場仍是可變隊色的程序模型。
import { mkdir,writeFile } from 'node:fs/promises'
import { AnimationClip, InterpolateDiscrete, QuaternionKeyframeTrack, VectorKeyframeTrack } from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { actorIds } from '../roster.ts'
import { gameInfo } from '../core/config.ts'
import { createActor, createBlade } from './actors.mjs'
import { motions, sample, ticksOf } from './motions.mjs'

const out = new URL('./glb/', import.meta.url)
const exporter = new GLTFExporter()

// Node 的 Blob 已有 arrayBuffer。此轉接只供這次 CLI 呼叫匯出器時使用。
async function encode(root, animations) {
  const shim = !globalThis.FileReader
  if (shim) globalThis.FileReader = class {
    async readAsArrayBuffer(blob) {
      this.result = await blob.arrayBuffer()
      this.onloadend()
    }
  }
  try {
    const data = await exporter.parseAsync(root,{binary:true,trs:true,animations})
    return new Uint8Array(data)
  } finally {
    if (shim) delete globalThis.FileReader
  }
}

function bake(actor, name) {
  const properties = []
  actor.pose()
  actor.root.traverse(node => {
    if (!node.isGroup || node === actor.root) return
    for (const key of ['position','quaternion','scale']) {
      properties.push({ node,key,base:node[key].toArray(),values:[] })
    }
  })
  const times = []
  for (let tick=0;tick<=ticksOf(name);tick++) {
    actor.pose(...sample(name,tick))
    times.push(tick/gameInfo.hz)
    for (const {node,key,values} of properties) {
      if (key === 'scale' && !node.visible) values.push(0,0,0)
      else node[key].toArray(values,values.length)
    }
  }
  const tracks = []
  for (const {node,key,base,values} of properties) {
    if (values.every((v,i) => Math.abs(v-base[i%base.length]) < 1e-9)) continue
    const Track = key === 'quaternion' ? QuaternionKeyframeTrack : VectorKeyframeTrack
    const track = new Track(node.name+'.'+key,times,values)
    if (key === 'scale' && node.name === 'Grip') track.setInterpolation(InterpolateDiscrete)
    tracks.push(track.optimize())
  }
  actor.pose()
  return new AnimationClip(name,times.at(-1),tracks)
}

await mkdir(out,{recursive:true})
for (const id of actorIds) {
  const actor = createActor(id)
  const animations = Object.keys(motions).map(key => bake(actor,key))
  const data = await encode(actor.root,animations)
  await writeFile(new URL(id+'.glb',out),data)
  actor.dispose()
  console.log(id,animations.length+' 段動畫',data.length+' bytes')
}
const blade = createBlade()
const data = await encode(blade,[])
await writeFile(new URL('blade.glb',out),data)
blade.traverse(node => { node.geometry?.dispose(); node.material?.dispose() })
console.log('blade',data.length+' bytes')
