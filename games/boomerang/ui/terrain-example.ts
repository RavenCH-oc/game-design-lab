import { createTerrain, replayTimeline, snapshot, step } from '../core/engine.ts'
import { terrainVersion, type TerrainId } from '../core/terrain.ts'
import type { Passage } from '../core/contact.ts'
import { expand } from '../record.ts'
import { Recap, type Moment } from './recap.ts'

// 只讀取局前選單列出的六段同源合成戰例，不接受使用者提供的路徑。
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
  if (id==='outpost-1' || !Object.hasOwn(examples,id)) throw Error('無此單機雙人戰例')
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
