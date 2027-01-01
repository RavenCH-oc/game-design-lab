import { Group, MeshBasicMaterial } from 'three'
import { deckMaterial } from './paint.mjs'
import { createTower } from './towers.mjs'
import { stage, fracture, rebuildDebris } from './floor.mjs'
import { createSky } from './sky.mjs'
import { Model } from './model.mjs'

function release(root, shared) {
  root.removeFromParent()
  root.traverse(node => {
    if (node.isMesh) {
      if (node.isInstancedMesh) node.dispose()
      node.geometry.dispose()
      if (!shared?.has(node.material)) node.material.dispose()
    }
  })
}

export function createIsland(map, quality = 'high') {
  const high = quality === 'high'
  const root = new Group(), deck = deckMaterial(map, high), sky = createSky(map, high)
  // 預警只換幾何，四次共用一份材質。避免每段又重新編譯相同的著色程式。
  const flash = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false })
  const shared = new Set([deck, flash])
  const bases = new Model()
  const towers = map.pillars.map(p => createTower(map, p, high, bases))
  root.name = map.id
  root.add(sky.root, bases.build('bases'), ...towers.map(tower => tower.root))

  let platform, active, danger, collapse, chips, dropped = 0, disposed = false
  function update(size, warning, targets, time, portrait, tilt = .74, motion = true, axes, transition) {
    if (disposed) return
    const clock = motion ? time : 0
    if (active !== size.tick) {
      if (platform) release(platform, shared)
      if (chips) { release(chips.root); chips = null }
      if (danger?.rubble && collapse === size.tick && motion) {
        chips = danger.rubble
        root.add(chips.root)
        dropped = time
      }
      active = size.tick
      platform = stage(map, size, deck, high)
      root.add(platform)
    }

    if (warning?.tick !== collapse) {
      if (danger) {
        release(danger.flash, shared)
        if (danger.rubble && chips !== danger.rubble) release(danger.rubble.root)
        danger = null
      }
      collapse = warning?.tick
      if (warning) {
        danger = fracture(map, size, warning, high && motion, flash)
        root.add(danger.flash)
      }
    }
    if (danger) danger.flash.material.opacity = .59 + .13 * Math.sin(12 * clock)
    // 使用指定刻的相位，跳到塌陷結束之後不能補播，倒帶則可再次顯示。
    if (transition && high && motion && !chips && transition.seconds <= .69) {
      chips = rebuildDebris(map, transition.previous, size)
      root.add(chips.root)
    }
    if (chips) {
      const elapsed = transition?.seconds ?? Math.max(0, time - dropped)
      if (transition) dropped = time - elapsed
      if (!motion || elapsed > .69) {
        release(chips.root)
        chips = null
      } else chips.tumble(elapsed)
    }
    sky.update(clock, portrait, tilt, axes)
    for (const tower of towers) tower.update(targets, clock, portrait, tilt)
  }
  function dispose() {
    if (disposed) return
    disposed = true
    release(root, shared)
    if (danger?.rubble) release(danger.rubble.root)
    deck.map?.dispose()
    for (const material of shared) material.dispose()
  }
  return { root, update, dispose }
}
