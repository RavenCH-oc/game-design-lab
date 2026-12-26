import { replayTimeline } from '../core/engine.ts'
import { isMapId, type MapId } from '../core/maps.ts'
import { expand } from '../record.ts'
import { Recap } from './recap.ts'

// 僅引用已收錄的 13 場合成對戰，選定並按播放後才載入該局。
const catalog = {
  'harbor-1-2': new URL('../trials/maps/replays/harbor-1-2.json',import.meta.url),
  'harbor-1-4': new URL('../trials/maps/replays/harbor-1-4.json',import.meta.url),
  'grove-1-2': new URL('../trials/maps/replays/grove-1-2.json',import.meta.url),
  'grove-1-4': new URL('../trials/maps/replays/grove-1-4.json',import.meta.url),
  'kiln-1-2': new URL('../trials/maps/replays/kiln-1-2.json',import.meta.url),
  'kiln-1-4': new URL('../trials/maps/replays/kiln-1-4.json',import.meta.url),
  'aurora-1-2': new URL('../trials/maps/replays/aurora-1-2.json',import.meta.url),
  'aurora-1-4': new URL('../trials/maps/replays/aurora-1-4.json',import.meta.url),
  'island-3-2': new URL('../trials/maps/replays/island-3-2.json',import.meta.url),
  'island-3-4': new URL('../trials/maps/replays/island-3-4.json',import.meta.url),
  'kick': new URL('../trials/maps/replays/kick.json',import.meta.url),
  'double': new URL('../trials/maps/replays/double.json',import.meta.url),
  'wipe': new URL('../trials/maps/replays/wipe.json',import.meta.url),
}

export function exampleURL(map: MapId, group: string) {
  if (!isMapId(map)) throw Error('未知場地')
  if (group === '2' || group === '4') return catalog[`${map}-${group}`]
  if (group === 'kick' || group === 'double' || group === 'wipe') return catalog[group]
  throw Error('未知戰例')
}

export async function example(map: MapId, group: string, signal?: AbortSignal) {
  const response = await fetch(exampleURL(map,group), { mode:'same-origin', signal })
  if (!response.ok) throw Error('未能讀取戰例')
  return buildExample(await response.json(),map,group)
}

export function buildExample(file: unknown, map: MapId, group: string) {
  const standard = group === '2' || group === '4'
  const record = expand(file)
  const moments = replayTimeline(record)
  const { tick, result } = moments.at(-1)!.view
  if (record.ticks !== tick || (standard && (record.mapId !== map || record.seats !== Number(group))) ||
      JSON.stringify(record.result) !== JSON.stringify(result)) throw Error('戰例與預期結果不符')
  return Recap.example(moments)
}
