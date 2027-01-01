import type { Vec } from './types.ts'

export const terrainVersion = 'terrain-1'
export const terrainVersion2 = 'terrain-2'
// 固定舊研究的四圖集合與順序。局前選擇使用完整清單，不擴充房間的 mapIds。
export const terrainIds = Object.freeze(['castle-1','bridges-1','altar-1','outpost-1'] as const)
export const newTerrainIds = Object.freeze(['sky-1','altar-3'] as const)
export const allTerrainIds = Object.freeze([...terrainIds, ...newTerrainIds] as const)
export type OriginalTerrainId = typeof terrainIds[number]
export type NewTerrainId = typeof newTerrainIds[number]
export type TerrainId = typeof allTerrainIds[number]
export type HitRule = 'drop' | 'return'

export function isNewTerrainId(id: unknown): id is NewTerrainId {
  return newTerrainIds.some(key => key === id)
}

export function isTerrainVersion(version: unknown): version is typeof terrainVersion | typeof terrainVersion2 {
  return version === terrainVersion || version === terrainVersion2
}
export type Stage = Readonly<Vec & { tick:number, cut?:number }>
export type Capsule = Readonly<{ a: Readonly<Vec>, b: Readonly<Vec>, r: number }>
export type Pit = Readonly<{ left:number, right:number, top:number, bottom:number }>
export type Terrain = Readonly<{
  id: TerrainId
  name: string
  hint: string
  seats: readonly (2 | 4)[]
  stages: readonly Stage[]
  duel: Readonly<Vec>
  royale: Readonly<Vec>
  walls: readonly Capsule[]
  holes: readonly Pit[]
  pillars: readonly never[]
}>

export function isTerrainId(id: unknown): id is TerrainId {
  return typeof id==='string' && allTerrainIds.some(key=>key===id)
}

// 原點在場心，+x 向右、+y 向下。切角以兩條直邊各截去的米數表示。
export function outline({x,y,cut=0}: Pick<Stage,'x'|'y'|'cut'>): Vec[] {
  return cut ? [{x:-x+cut,y:-y},{x:x-cut,y:-y},{x,y:-y+cut},{x,y:y-cut},
    {x:x-cut,y},{x:-x+cut,y},{x:-x,y:y-cut},{x:-x,y:-y+cut}] :
    [{x:-x,y:-y},{x,y:-y},{x,y},{x:-x,y}]
}
