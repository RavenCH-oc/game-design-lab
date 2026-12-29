import type { Terrain } from '../core/terrain.ts'
import type { createIsland } from './island.mjs'

export declare function createTerrainScene(map: Terrain, quality?: 'high' | 'low'): ReturnType<typeof createIsland>
