import assert from 'node:assert/strict'
import { expect,it } from 'vitest'
import { createRoyaleCandidate } from '../ai/royale-candidate.ts'
import { levels } from '../ai/profiles.ts'
import { createBot, createState, getMap, mapIds, step, view } from '../index.ts'
import { launchQuery, readLaunch, trialLevel } from '../ui/launch.ts'
import { experiment } from './ai-escape-bot.ts'

it('混戰試驗只有顯式選用且確實有開場或尋路差異的局才顯示，經圖鑑仍可保留',()=>{
  for (const game of ['throw','dash','block','duel','royale'] as const) for (const map of mapIds) {
    for (const level of [...levels,'still','fixed','sparring'] as const) {
      const query = new URLSearchParams({ game,map,level })
      expect(readLaunch(query).wide).toBeUndefined()
      query.set('bots','flank')
      const possible = game==='royale' && (level==='normal' ||
        (level==='hard'||level==='master'||level==='easy') && !!getMap(map).holes.length)
      expect(trialLevel(game,level,map)).toBe(possible ? level : undefined)
      const info = readLaunch(query)
      expect(info.wide).toBe(possible ? true : undefined)
      expect(readLaunch(new URLSearchParams(launchQuery(info)))).toEqual(info)
      query.set('bots','constructor')
      expect(readLaunch(query).wide).toBeUndefined()
    }
  }
})

it('直接呼叫時仍保護雙人，四席死去兩席後試驗走法仍跟四席原型相同',()=>{
  for (const count of [2,4] as const) for (const map of mapIds) for (const level of levels) {
    let s = createState(54,'duel','C150',map,count)
    const a = createRoyaleCandidate(217,level)
    const b = count===2 ? createBot(217,level) :
      experiment(217,level,'route',level==='normal'?'curveNormal':'base')
    if (count===4) s = step(s,{},['C','D']).state
    expect(s.players.filter(p=>!p.dead)).toHaveLength(2)
    for (let tick=0;tick<150 && !s.result;tick++) {
      const shot = view(s,'B')
      const before = JSON.stringify(shot)
      const input = a(shot)
      assert.equal(JSON.stringify(shot),before)
      assert.deepEqual(input,b(shot))
      s=step(s,{ B:input }).state
    }
  }
})

it('混戰網址省略難度時與大廳預設簡單相同，無效難度不會開啟尋路試驗',()=>{
  for(const map of mapIds) {
    const query=new URLSearchParams({game:'royale',map,bots:'flank'})
    const launch=readLaunch(query)
    expect(launch.wide).toBe(getMap(map).holes.length ? true : undefined)
    expect(readLaunch(new URLSearchParams(launchQuery(launch)))).toEqual(launch)
    query.set('level','easy')
    expect(readLaunch(query).wide).toBe(launch.wide)
    query.set('level','invalid')
    expect(readLaunch(query).wide).toBeUndefined()
    query.delete('level')
    query.delete('bots')
    expect(readLaunch(query).wide).toBeUndefined()
  }
})
