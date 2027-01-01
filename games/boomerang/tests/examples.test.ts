import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { mapIds, replay, replayTimeline, snapshot } from '../index.ts'
import { expand } from '../record.ts'
import { exampleURL, buildExample } from '../ui/examples.ts'

const choices = [
  ...mapIds.flatMap(id => ['2','4'].map(group=>[id,group] as const)),
  ...['double','kick','wipe'].map(group=>['harbor-1',group] as const),
]

for (const [map,group] of choices) {
  it(map + ' 戰例 ' + group + ' 按原合成輸入重播至終局，包含初態、全部事件和淘汰後回合',()=>{
    const file = JSON.parse(readFileSync(exampleURL(map,group),'utf8'))
    const clip = buildExample(file,map,group)
    const record = expand(file)
    const { state, events } = replay(record)
    expect(clip.first).toBe(0)
    expect(clip.last).toBe(state.tick)
    expect(clip.at(0).events).toEqual([])
    expect(clip.at(clip.last).view).toEqual(snapshot(state))
    expect(clip.at(clip.last).view.result).toEqual(file.result)
    const collected = Array.from({ length:state.tick },(_,t)=>clip.at(t+1).events)
    expect(collected).toEqual(events)
    const first=clip.at(0).view
    expect(Object.keys(first).sort()).toEqual(['brake','mapId','players','result','tick'])
    first.players[0].pos.x = 100
    expect(clip.at(1).view.players[0].pos.x).not.toBe(100)
    clip.seek(clip.last)
    expect(clip.tick).toBe(file.ticks)
    clip.play(0)
    expect(clip.tick).toBe(0)
    expect(clip.playing).toBe(true)
  })
}

it('限制戰例目錄，拒絕場地錯誤、混合格式、長度與結果不符',()=>{
  const file = JSON.parse(readFileSync(exampleURL('kiln-1','2'),'utf8'))
  expect(()=>exampleURL('kiln-1','../unknown')).toThrow('未知戰例')
  expect(()=>exampleURL('kiln-1','constructor')).toThrow('未知戰例')
  expect(()=>buildExample(file,'harbor-1','2')).toThrow('預期結果')
  expect(()=>buildExample({...file,result:null},'kiln-1','2')).toThrow('預期結果')
  expect(()=>expand({...file,frames:[]})).toThrow('一種動作格式')
  const record=expand(file)
  expect(()=>replayTimeline({...record,frames:[...record.frames,record.frames[0]!]})).toThrow('終局後')
})
