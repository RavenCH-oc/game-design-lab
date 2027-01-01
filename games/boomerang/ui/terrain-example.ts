import { createTerrain, replayTimeline, snapshot, step } from '../core/engine.ts'
import { isNewTerrainId, terrainVersion, terrainVersion2, type TerrainId } from '../core/terrain.ts'
import type { Passage } from '../core/contact.ts'
import { expand } from '../record.ts'
import { Recap, type Moment } from './recap.ts'

// 只讀取局前選單列出的同源合成戰例，不接受使用者提供的路徑。
const examples = {
  'castle-1': [
    { url:new URL('../trials/terrain/skill-corner.json',import.meta.url), tick:243, reason:'back' },
    { url:new URL('../trials/terrain/skill-corner-control.json',import.meta.url), tick:253, reason:'slash' },
  ],
  'bridges-1': [
    { url:new URL('../trials/terrain/skill-edge.json',import.meta.url), tick:163, reason:'kick' },
    { url:new URL('../trials/terrain/skill-edge-control.json',import.meta.url), tick:166, reason:'slash' },
  ],
  'altar-1': [
    { url:new URL('../trials/terrain/skill-lane.json',import.meta.url), tick:152, reason:'out' },
    { url:new URL('../trials/terrain/skill-lane-control.json',import.meta.url), tick:108, reason:'out' },
  ],
} as const

function choose(id:TerrainId,control:boolean) {
  if (id==='outpost-1' || isNewTerrainId(id) || !Object.hasOwn(examples,id)) throw Error('無此單機雙人戰例')
  return examples[id][control?1:0]
}

export function buildTerrainExample(file:unknown,id:TerrainId,control:boolean) {
  const expected=choose(id,control)
  const r=expand(file)
  if (r.version!==terrainVersion || r.mapId!==id || r.seats!==2 || r.seed!==8302100 ||
      r.ticks!==expected.tick || r.frames.length!==r.ticks) throw Error('戰術戰例版本不符')
  const timeline=replayTimeline(r)
  const result=timeline.at(-1)!.view.result
  if (result?.winner!==(control?'B':'A') || result.reason!==expected.reason ||
      JSON.stringify(result)!==JSON.stringify(r.result)) throw Error('戰術戰例結算不符')
  let s=createTerrain(r.seed,id,2)
  const moments:Moment[]=[{view:snapshot(s),events:[]}]
  for(const frame of r.frames) {
    const trace: Passage[]=[]
    s=step(s,frame,[],trace).state
    moments.push({...timeline[s.tick]!,trace})
  }
  return Recap.example(moments)
}

export async function terrainExample(id:TerrainId,control:boolean,signal:AbortSignal):Promise<Recap> {
  const response=await fetch(choose(id,control).url,{mode:'same-origin',signal})
  if (!response.ok) throw Error('無法讀取戰術戰例')
  return buildTerrainExample(await response.json(),id,control)
}

// 四人戰例直接從四席回放逐刻重建，避免沿用雙人的 S2、投影高度或近失判定。
export function buildReturnExample(file:unknown,counter:boolean) {
  const record=expand(file)
  if (record.version!==terrainVersion2 || record.mapId!=='bridges-1' || record.seats!==4 ||
      record.hitRule!=='return' || record.seed!==420999 || record.ticks!==(counter ? 275 : 289) ||
      record.frames.length!==record.ticks) throw Error('四人返程戰例版本不符')
  const moments=replayTimeline(record), result=moments.at(-1)!.view.result
  if (result?.winner!==(counter?'B':'A') || result.reason!==(counter?'slash':'out') ||
      JSON.stringify(result)!==JSON.stringify(record.result)) throw Error('四人返程戰例結算不符')
  if (!moments[246]!.events.some(e=>e.type==='impact' && e.phase==='out' && e.id==='A' && e.targets.includes('C')) ||
      !moments[258]!.events.some(e=>e.type==='push' && e.id==='A') ||
      !moments[266]!.events.some(e=>e.type==='impact' && e.phase==='back' && e.id==='A' && e.targets.includes('D')) ||
      !moments[266]!.view.players[0].blade.harmless) throw Error('四人返程戰例出招不符')
  return Recap.example(moments)
}

export async function returnExample(counter:boolean,signal:AbortSignal):Promise<Recap> {
  const url=counter ? new URL('../trials/return/combat/counter.json',import.meta.url) :
    new URL('../trials/return/combat/kick.json',import.meta.url)
  const response=await fetch(url,{mode:'same-origin',signal})
  if (!response.ok) throw Error('無法讀取四人返程戰例')
  return buildReturnExample(await response.json(),counter)
}
