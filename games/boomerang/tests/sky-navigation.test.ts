import { expect, it } from 'vitest'
import { createTerrain, player, replayTimeline, type Difficulty } from '../index.ts'
import { skyRegion } from '../core/sky.ts'
import { simulate, verify } from './maps-roster.ts'
import { traffic } from './sky-traffic.ts'
import { levels } from '../ai/profiles.ts'

it.each(levels)('%s 追趕轉向的對手，能自行登島與離島', mode => {
  const {row} = traffic('retreat',mode,'A')
  expect(row).toMatchObject({origins:'left|center',places:'center|right'})
})

it('普通 AI 上中島後等冷卻再跨岸，沒有調整預設衝刺時序', () => {
  const {row} = traffic('relay','normal','A')
  expect(row).toMatchObject({dashes:'126|286',lands:'137|297',places:'center|right'})
})

// 同一探索種子直接建立原 AI。第一次兩端交錯而過，第二次要能改從中島會合。
function crossing(seed: number, mode: Difficulty, strategies: number[]) {
  const land: [number,string,string][] = []
  const s = createTerrain(seed,'sky-1',strategies.length===2 ? 2 : 4)
  const run = simulate(s,strategies.map(strategy=>({mode,strategy})))
  for (const {view,events} of replayTimeline(verify(run))) {
    for (const e of events) if (e.type==='land' && (e.id==='A' || e.id==='B')) {
      land.push([view.tick,e.id,skyRegion(player(view,e.id).pos)??''])
    }
  }
  return { land, ticks:run.state.tick }
}

it('浮空島四席退至兩人，避免生還者追逐移動目標而沿岸反覆掉頭', () => {
  const {land,ticks} = crossing(732500300,'normal',[2066375600,494805839,1889482850,1505314389])
  expect(land).toEqual([[127,'A','right'],[127,'B','left'],[287,'A','center'],[287,'B','center']])
  expect(ticks).toBeLessThan(600)
})

it('浮空島雙大師反向過端路後轉向中島，不持續互換岸', () => {
  const {land,ticks} = crossing(732500100,'master',[4227639469,744321576])
  expect(land).toEqual([[97,'A','right'],[97,'B','left'],[250,'A','center'],[250,'B','center']])
  expect(ticks).toBeLessThan(600)
})
