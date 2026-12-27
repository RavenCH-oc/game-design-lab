import { createSeries, replayTimeline, snapshot, step } from '../core/engine.ts'
import { isMapId, type MapId } from '../core/maps.ts'
import { expand } from '../record.ts'
import type { Passage } from '../core/contact.ts'
import { Recap, type Moment } from './recap.ts'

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

// 只讀兩份固定的原版大師輸入。另算量測供逐刻比較，與目前選角頁的局無關。
const counter = {
  kick:new URL('../trials/master/reference/combo.json',import.meta.url),
  skip:new URL('../trials/master/reference/noKick.json',import.meta.url),
}
export async function masterExample(demo:'kick'|'skip', signal:AbortSignal) {
  const response=await fetch(counter[demo],{mode:'same-origin',signal})
  if (!response.ok) throw Error('無法載入戰例')
  const record=expand(await response.json())
  if (record.version!=='series-1' || record.series!=='S2' || record.seed!==4001 ||
      record.start!=='duel' || record.mapId!=='aurora-1') throw Error('戰例設定不符')
  const timeline=replayTimeline(record)
  let state=createSeries(record.seed,record.start,record.mapId,record.series)
  const moments:Moment[]=[{view:snapshot(state),events:[]}]
  for (const frame of record.frames) {
    const trace:Passage[]=[]
    const next=step(state,frame,[],trace)
    state=next.state
    moments.push({...timeline[state.tick]!,trace})
  }
  if (record.ticks!==state.tick || state.tick!==(demo==='kick'?117:171) ||
      state.result?.winner!==(demo==='kick'?'A':'B') ||
      JSON.stringify(record.result)!==JSON.stringify(state.result)) throw Error('戰例結果不符')
  return Recap.example(moments)
}
