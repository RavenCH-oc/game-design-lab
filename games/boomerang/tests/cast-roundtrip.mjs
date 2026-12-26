// 重新讀取交付的 GLB，逐刻比較所有關節與實際上場程式的姿勢。
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { AnimationMixer, Box3, LoopOnce, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { gameInfo } from '../core/config.ts'
import { createActor,createBlade } from '../cast/actors.mjs'
import { motions,sample,ticksOf } from '../cast/motions.mjs'

async function load(id) {
  const buffer = await readFile(new URL('../cast/glb/'+id+'.glb',import.meta.url))
  assert.equal(buffer.toString('ascii',0,4),'glTF')
  assert.equal(buffer.readUInt32LE(4),2)
  assert.equal(buffer.readUInt32LE(8),buffer.length)
  const json = JSON.parse(buffer.toString('utf8',20,20+buffer.readUInt32LE(12)))
  assert.equal(json.buffers.length,1)
  assert.equal(json.buffers[0].uri,undefined)
  assert.equal(json.images,undefined)
  return new GLTFLoader().parseAsync(buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength),'')
}

function geometry(root, scene) {
  const names = new Set(), normal = new Vector3()
  let meshes = 0, triangles = 0
  root.traverse(obj => {
    assert.ok(obj.name && !names.has(obj.name))
    names.add(obj.name)
    const saved = scene.getObjectByName(obj.name)
    assert.ok(saved)
    if (obj !== root) assert.equal(saved.parent.name,obj.parent.name)
    if (!obj.isMesh) return
    const a = obj.geometry, b = saved.geometry
    meshes++
    triangles += a.index.count/3
    assert.deepEqual(b.index.array,a.index.array)
    for (const attr of ['position','normal','color']) {
      const src = a.attributes[attr], copy = b.attributes[attr]
      assert.equal(src.count,copy.count)
      for (let i = 0; i < src.count; i++) {
        if (attr === 'normal') assert.ok(Math.abs(normal.fromBufferAttribute(src,i).lengthSq()-1)<1e-5)
        for (let j=0;j<3;j++) assert.ok(Math.abs(src.getComponent(i,j)-copy.getComponent(i,j)) < 1e-6)
      }
    }
  })
  return { meshes,triangles }
}

export async function auditActor(id) {
  const actor = createActor(id), { scene,animations } = await load(id)
  const counts = geometry(actor.root,scene)
  assert.deepEqual(animations.map(clip=>clip.name),Object.keys(motions))
  const joints = []
  actor.root.traverse(node => {
    if (node.isGroup) joints.push({node,saved:scene.getObjectByName(node.name)})
  })
  const mixer = new AnimationMixer(scene)
  const box = new Box3().setFromObject(actor.root,true)
  assert.ok(Math.abs(box.min.y) < 1e-7)
  const height = box.max.y
  let frames = 0
  for (const clip of animations) {
    const key = clip.name, end = ticksOf(key)
    assert.ok(Math.abs(clip.duration-end/gameInfo.hz) < 1e-6)
    const playback = mixer.clipAction(clip).setLoop(LoopOnce,1)
    playback.clampWhenFinished = true
    playback.play()
    for (let tick=0;tick<=end;tick++) {
      actor.pose(...sample(key,tick))
      mixer.setTime(Math.fround(tick/gameInfo.hz))
      for (const {node,saved} of joints) {
        const mark = id+' '+key+' '+tick+' '+node.name
        assert.ok(saved.position.distanceTo(node.position) < 1e-5,mark+' 位置')
        assert.ok(Math.abs(Math.abs(saved.quaternion.dot(node.quaternion))-1) < 1e-5,mark+' 旋轉')
        assert.ok(node.visible ? saved.scale.distanceTo(node.scale) < 1e-5 : saved.scale.length() === 0,mark+' 持鏢')
      }
      if (key !== 'fall') {
        box.setFromObject(actor.root,true)
        assert.ok(box.min.y >= -1e-6,id+' '+key+' '+tick+' 穿地')
      }
      frames++
    }
    playback.stop()
  }
  // 移動與投擲並行、離手與收勢，以及由任一幀直接切回待機，不改外部原點與角度。
  const grip = actor.root.getObjectByName('Grip'), leg = actor.root.getObjectByName('Thigh_L')
  actor.root.position.set(2,0,-1)
  actor.root.rotation.y = .72
  actor.pose('throw',.33,.08,true,false)
  const still = leg.quaternion.clone()
  actor.pose('throw',.33,.08,true,true)
  assert.ok(leg.quaternion.angleTo(still)>.1)
  assert.ok(grip.visible)
  actor.pose('throw',.01,.15,false,true)
  assert.ok(!grip.visible)
  actor.pose()
  assert.deepEqual(actor.root.position.toArray(),[2,0,-1])
  assert.equal(actor.root.rotation.y,.72)
  assert.ok(grip.visible)
  let releases = 0
  actor.root.traverse(n => n.geometry?.addEventListener('dispose',()=>releases++))
  actor.dispose()
  assert.equal(releases,counts.meshes)
  return { ...counts,height,frames }
}

export async function auditBlade() {
  const blade = createBlade()
  const {scene} = await load('blade')
  geometry(blade,scene)
  const box = new Box3().setFromObject(blade,true)
  return box.getSize(new Vector3()).toArray()
}
