// 只供新圖的場景測試。從原生出生點重播兩種檔案，逐刻比公開視野、內部狀態與事件。
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { recordReplay, replay, replayTimeline, snapshot, step, type Event, type Frame, type State } from '../index.ts'
import { expand } from '../record.ts'

export function checkScene(name:string|undefined, initial:()=>State, states:State[], frames:Frame[], history:Event[][]) {
  const state=states.at(-1)!
  assert.equal(states.length,state.tick+1)
  assert.equal(history.length,state.tick)
  const full=recordReplay(state,frames), {frames:_,...header}=full
  const changes:[number,Frame][]=[]
  for (const [i,frame] of frames.entries()) {
    if (!i || JSON.stringify(frame)!==JSON.stringify(frames[i-1])) changes.push([i,frame])
  }
  const packed={...header,ticks:state.tick,result:state.result,changes}
  for (const source of [full,packed]) {
    const record=expand(JSON.parse(JSON.stringify(source)))
    assert.deepEqual(replay(record),{state,events:history})
    const timeline=replayTimeline(record)
    assert.equal(timeline.length,state.tick+1)
    let s=initial()
    assert.deepEqual(s,states[0])
    assert.deepEqual(timeline[0],{view:snapshot(s),events:[]})
    for (const [i,frame] of record.frames.entries()) {
      const next=step(s,frame)
      assert.deepEqual(next.state,states[i+1])
      assert.deepEqual(next.events,history[i])
      assert.deepEqual(timeline[i+1],{view:snapshot(next.state),events:next.events})
      s=next.state
    }
  }
  if (name) {
    const file=new URL('../trials/return/'+name+'.json',import.meta.url)
    const json=JSON.stringify(packed)+'\n'
    if (process.argv.includes('--write')) writeFileSync(file,json)
    if (process.argv.includes('--check')) assert.equal(readFileSync(file,'utf8').replaceAll('\r',''),json)
  }
  return changes.length
}
