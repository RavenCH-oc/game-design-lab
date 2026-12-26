import { BoxGeometry, Color, DynamicDrawUsage, InstancedMesh, MeshBasicMaterial, Object3D } from 'three'

// 全場共用一個實例池。速度與壽命只影響碎片，不參與碰撞、輸入及重播。
export function particles(scene, high) {
  const count = high ? 180 : 48
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), count)
  const dummy = new Object3D(), tint = new Color()
  mesh.frustumCulled = false
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.count = 0
  scene.add(mesh)
  const pool = []
  let serial = 0
  function burst(kind, pos, tone, now) {
    const win = kind === 'win', falling = kind === 'death', sparks = kind === 'parry' || kind === 'wall'
    const size = win ? 72 : falling ? 22 : sparks ? 14 : 8
    const n = high ? size : Math.ceil(size * 0.42)
    const palette = win ? ['#fff4af','#ff7656','#5bfbff','#fac536','#579eff','#ffe6ee'] :
      sparks ? ['#fff9d8','#ffb731','#fff082'] : ['#ffffff', tone, tone]
    for (let i = 0; i < n; i++) {
      const angle = i * 2.39996 + serial * 0.23
      const speed = (win ? 3.8 : sparks ? 4.8 : 2.6) * (0.5 + (i % 9) / 9)
      const radius = win ? 0.45 : 0.18
      const x = Math.cos(angle), z = Math.sin(angle)
      if (pool.length === count) pool.shift()
      pool.push({
        x: pos.x + radius * x, z: pos.y + radius * z, y: win ? 1.15 : 0.48,
        vx: x * speed, vz: z * speed, vy: (win ? 5.5 : falling ? 3.4 : 1.65) * (0.7 + i % 7 / 8),
        start: now + (win ? (i % 13) * 0.028 : 0), life: win ? 1.3 : falling ? 0.52 : 0.24,
        color: palette[i % palette.length], w: win ? 0.115 : sparks ? 0.06 : 0.08, angle,
      })
    }
    serial++
  }
  function paint(now, enabled) {
    if (!enabled) pool.length = 0
    let k = 0
    for (let i = pool.length - 1; i >= 0; --i) {
      const p = pool[i], dt = now - p.start
      if (dt < 0) continue
      if (dt >= p.life) { pool.splice(i, 1); continue }
      const w = p.w * (1 - (dt / p.life) ** 3)
      dummy.position.set(p.x + dt * p.vx, p.y + dt * (p.vy - 6.8 * dt), p.z + dt * p.vz)
      dummy.rotation.set(p.angle + dt * 11, p.angle + dt * 5, dt * 7)
      dummy.scale.set(w, w * 2.6, w * 0.5)
      dummy.updateMatrix()
      mesh.setMatrixAt(k, dummy.matrix)
      mesh.setColorAt(k++, tint.set(p.color))
    }
    mesh.count = k
    if (k) mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true
  }
  return {
    burst, paint,
    clear() { pool.length = serial = mesh.count = 0 },
    dispose() { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose() },
  }
}
