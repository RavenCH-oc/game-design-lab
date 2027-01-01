// 重新讀取交付的 GLB，逐刻比較所有關節與實際上場程式的姿勢。
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { AnimationMixer, Box3, LoopOnce, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { gameInfo } from '../core/config.ts'
import { createActor,createBlade } from '../cast/actors.mjs'
import { motions,sample,ticksOf } from '../cast/motions.mjs'
import { galleryFrame } from '../cast/studio.mjs'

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

// 每公分記錄所有頂點繞 Y 軸一圈後的最大半徑，再用這個上界檢查任意水平角。
function framing(root,key) {
  const bands = new Float64Array(200), point = new Vector3()
  function collect(tick) {
    root.updateMatrixWorld()
    let bottom = Infinity, top = -Infinity
    root.traverseVisible(node => {
      if (!node.isMesh) return
      const pos = node.geometry.attributes.position
      for (let i=0; i<pos.count; i++) {
        const {x,y,z} = point.fromBufferAttribute(pos,i).applyMatrix4(node.matrixWorld)
        const band = Math.max(0,Math.floor(y*100))
        bands[band] = Math.max(bands[band],x*x+z*z)
        bottom = Math.min(bottom,y)
        top = Math.max(top,y)
      }
    })
    assert.ok(bottom>=-1e-6,root.name+' '+key+' '+tick+' 穿地')
    assert.ok(top<2,root.name+' '+key+' '+tick+' 超過量測上限')
  }
  function check() {
    for (let i=0;i<=30;i++) {
      const pitch = .03+i/30*(1.36-.03)
      const [height,,center] = galleryFrame(key,pitch,3,1)
      const [wide] = galleryFrame(key,pitch,.5,1)
      bands.forEach((r2,b) => {
        if (!r2) return
        const r = Math.sqrt(r2)
        const y = Math.max(Math.abs(b/100-center),Math.abs((b+1)/100-center))
        assert.ok(y*Math.cos(pitch)+r*Math.sin(pitch) < height/2 && r < wide*.5/2,
          root.name+' '+key+' 俯角 '+pitch+' 模型超出原始畫幅')
      })
    }
  }
  return {collect,check}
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
    const bounds = key === 'fall' ? null : framing(actor.root,key)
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
      bounds?.collect(tick)
      frames++
    }
    bounds?.check()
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
