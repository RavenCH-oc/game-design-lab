// 依已凍結的研究紀錄，將實際試玩工廠與試驗工廠放在同一份公開視野上逐刻比對。
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { levels } from '../ai/profiles.ts'
import { createRoyaleCandidate } from '../ai/royale-candidate.ts'
import { createBot, createState, mapIds, type Mode } from '../index.ts'
import { experiment } from './ai-escape-bot.ts'
import { loadTrials } from './ai-escape-report.ts'
import { simulate, verify } from './maps-roster.ts'

const { rows } = loadTrials('holdout')
const report = []
for (const map of mapIds) {
  let games=0, ticks=0, samples=0, normal=0, two=0
  for (const row of rows) {
    if (row.map !== map) continue
    const { mode, role, serial } = row
    const useOpening = mode === 'normal' || mode === 'mixed'
    if (row.label !== (useOpening ? 'both' : 'route')) continue
    const modes: readonly Mode[] = mode==='mixed' || role==='mixed' ? levels :
      [role==='same' ? mode : role,mode,mode,mode]
    const strategies = modes.map((_,i)=>(Math.imul(serial,2654435761)+Math.imul(i+1,2246822519))>>>0)
    const seats = row.strategies.split('|').map(Number).map(strategy=>{
      const k = strategies.indexOf(strategy)
      assert.ok(k>=0)
      return { strategy,mode:modes[k]! }
    })
    const game = simulate(createState(serial,'duel','C150',map,4),seats,undefined,(seed,level)=>{
      if (level==='fixed'||level==='sparring'||level==='still') return createBot(seed,level)
      const a=experiment(seed,level,'route',level==='normal'?'curveNormal':'base')
      const b=createRoyaleCandidate(seed,level)
      return v=>{
        const expected=a(v), input=b(v)
        assert.deepEqual(input,expected)
        samples++
        if (level==='normal') normal++
        if (v.world.players.filter(p=>!p.dead).length===2) two++
        return input
      }
    })
    verify(game)
    assert.equal(game.state.tick,row.ticks)
    assert.equal(game.result.winner ?? 'draw',row.winner)
    assert.equal(game.result.reason,row.reason)
    games++
    ticks+=row.ticks
  }
  assert.equal(games,1248)
  const data={ map,games,ticks,samples,normal,two }
  console.log(data)
  report.push(data)
}
const path = new URL('../trials/ai/royale-candidate.json',import.meta.url)
if (process.argv.includes('--write')) writeFileSync(path,JSON.stringify(report,null,2)+'\n')
else assert.deepEqual(report,JSON.parse(readFileSync(path,'utf8')))
