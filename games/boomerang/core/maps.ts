import { settings } from './config.ts'
import { terrains } from './layouts.ts'
import { isTerrainId, type Terrain, type TerrainId } from './terrain.ts'
import type { Vec } from './types.ts'

// ID 的尾碼鎖定碰撞資料。場景、材質和裝飾皆不參與判定。
export const mapIds = Object.freeze(['island-3', 'harbor-1', 'grove-1', 'kiln-1', 'aurora-1'] as const)
export type MapId = typeof mapIds[number]
// 房間、原版建局與舊回放只用 MapId。只有場地查詢及公開畫面能同時讀取兩種 ID。
export type FieldId = MapId | TerrainId
type Hole = Readonly<{ left: number, right: number, top: number, bottom: number }>
export type ArenaMap = Readonly<{
  id: MapId
  name: string
  pillars: readonly Readonly<Vec>[]
  holes: readonly Hole[]
}>

function layout(id: MapId, name: string, pillars: readonly Vec[], holes: readonly Hole[] = []): ArenaMap {
  return Object.freeze({ id, name,
    pillars: Object.freeze(pillars.map(p => Object.freeze({ ...p }))),
    holes: Object.freeze(holes.map(h => Object.freeze({ ...h }))),
  })
}

// 全部地圖與其對角出生點都有半轉對稱。五段邊界與柱半徑沿用 settings。
const maps: Record<MapId, ArenaMap> = {
  'island-3': layout('island-3', '浮島練習場', settings.pillars, settings.holes),
  'harbor-1': layout('harbor-1', '晴帆港', settings.pillars),
  'grove-1': layout('grove-1', '風車原', [{ x: -4.3, y: 1.15 }, { x: 4.3, y: -1.15 }]),
  'kiln-1': layout('kiln-1', '赤陶窯', settings.pillars, [
    { left: -0.8, right: 0.8, top: -3.525, bottom: -2.575 },
    { left: -0.8, right: 0.8, top: 2.575, bottom: 3.525 },
  ]),
  'aurora-1': layout('aurora-1', '極光台', [
    { x: -4.2, y: -2.15 }, { x: 4.2, y: 2.15 },
    { x: -4.2, y: 2.15 }, { x: 4.2, y: -2.15 },
  ]),
}

export function isMapId(value: unknown): value is MapId {
  return typeof value === 'string' && Object.hasOwn(maps, value)
}
export function getTerrain(id: TerrainId): Terrain {
  if (!isTerrainId(id)) throw Error('未知戰術地圖版本')
  return terrains[id]
}
export function getMap(id?: MapId): ArenaMap
export function getMap(id: TerrainId): Terrain
export function getMap(id?: FieldId): ArenaMap | Terrain
export function getMap(id: FieldId = 'island-3'): ArenaMap | Terrain {
  if (isTerrainId(id)) return terrains[id]
  if (!isMapId(id)) throw Error('未知地圖版本')
  return maps[id]
}
