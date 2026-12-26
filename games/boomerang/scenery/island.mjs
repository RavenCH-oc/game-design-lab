import { Group } from 'three'
import { deckMaterial } from './paint.mjs'
import { createTower } from './towers.mjs'
import { stage, fracture } from './floor.mjs'
import { createSky } from './sky.mjs'
import { Model } from './model.mjs'

function release(root, shared) {
  root.removeFromParent()
  root.traverse(node => {
    if (node.isMesh) {
      node.geometry.dispose()
      if (node.material !== shared) node.material.dispose()
    }
  })
}

export function createIsland(map, quality = 'high') {
  const high = quality === 'high'
  const root = new Group(), deck = deckMaterial(map, high), sky = createSky(map, high)
  const bases = new Model()
  const towers = map.pillars.map(p => createTower(map, p, high, bases))
  root.name = map.id
  root.add(sky.root, bases.build('bases'), ...towers.map(tower => tower.root))

  let platform, active, danger, collapse, chips, dropped = 0, disposed = false
  function update(size, warning, players, time, portrait, tilt = .74, motion = true) {
    if (disposed) return
    const clock = motion ? time : 0
    if (active !== size.tick) {
      if (platform) release(platform, deck)
      if (chips) { release(chips); chips = null }
      if (danger && collapse === size.tick && high && motion) {
        chips = danger.rubble
        root.add(chips)
        dropped = time
      }
      active = size.tick
      platform = stage(map, size, deck, high)
      root.add(platform)
    }

    if (warning?.tick !== collapse) {
      if (danger) {
        release(danger.flash)
        if (chips !== danger.rubble) release(danger.rubble)
        danger = null
      }
      collapse = warning?.tick
      if (warning) {
        danger = fracture(map, size, warning, high && motion)
        root.add(danger.flash)
      }
    }
    if (danger) danger.flash.material.opacity = .59 + .13 * Math.sin(12 * clock)
    if (chips) {
      const elapsed = Math.max(0, time - dropped)
      if (!motion || elapsed > .69) {
        release(chips)
        chips = null
      } else {
        chips.position.y = -1.25 * elapsed - 11 * elapsed * elapsed
        chips.scale.x = chips.scale.z = 1 + .18 * elapsed
      }
    }
    sky.update(clock, portrait, tilt)
    for (const tower of towers) tower.update(players, clock, portrait, tilt)
  }
  function dispose() {
    if (disposed) return
    disposed = true
    release(root, deck)
    if (danger) release(danger.rubble)
    deck.map?.dispose()
    deck.dispose()
  }
  return { root, update, dispose }
}
