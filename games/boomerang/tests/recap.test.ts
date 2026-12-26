import { expect, it } from 'vitest'
import { createState, snapshot, step } from '../index.ts'
import { milliseconds, Recap } from '../ui/recap.ts'

it('單機六秒回看含首尾兩刻，沒有種子、待發招或私有路徑，重設會清空', () => {
  const tape = new Recap()
  let state = createState(31)
  for (let t = 0; t <= 995; t++) {
    tape.remember(snapshot(state))
    state = step(state).state
  }
  expect(tape.first).toBe(635)
  expect(tape.last).toBe(995)
  for (let t = tape.first; t <= tape.last; t++) {
    const { view } = tape.at(t)
    expect(view.tick).toBe(t)
    expect(view).not.toHaveProperty('pending')
    expect(view).not.toHaveProperty('seed')
    expect(view).not.toHaveProperty('paths')
  }
  expect(() => tape.at(634)).toThrow(RangeError)
  tape.play(100)
  expect(tape.frame(100).view.tick).toBe(tape.first)
  tape.clear()
  expect(tape.playing).toBe(false)
  expect(() => tape.at(995)).toThrow(RangeError)
  expect(() => tape.remember(snapshot(state))).toThrow('逐刻')
})

it('真投擲局可半速與四分之一速播放、前後逐刻、夾住首尾並重播，不改結果', () => {
  const tape = new Recap()
  let state = createState(42,'throw')
  tape.remember(snapshot(state))
  while (!state.result) {
    const next = step(state, state.tick ? {} : { A: { action: { kind: 'throw', dir: { x: 1, y: 0 } } } })
    state = next.state
    tape.remember(snapshot(state), next.events)
  }
  expect(tape.last).toBe(39)
  expect(tape.at(0).view.result).toBeNull()
  expect(tape.at(1).view.players[0].stance?.kind).toBe('throw')
  expect(tape.at(39).events).toContainEqual({ type: 'death', id: 'B', cause: 'out' })
  const final = structuredClone(tape.at(39))
  tape.play(0)
  expect(tape.frame(200).view.tick).toBe(6)
  tape.speed = .25
  expect(tape.frame(400).view.tick).toBe(9)
  tape.seek(tape.tick - 1)
  expect(tape.frame(9000).view.tick).toBe(8)
  tape.play(9000)
  expect(tape.frame(18000).view.tick).toBe(11)
  tape.seek(-9)
  expect(tape.tick).toBe(0)
  tape.seek(100)
  expect(tape.tick).toBe(39)
  tape.play(0)
  expect(tape.tick).toBe(0)
  tape.speed = 1
  for (const ms of [200,400,600,milliseconds(39)]) tape.frame(ms)
  expect(tape.playing).toBe(false)
  expect(tape.at(tape.tick)).toEqual(final)
  expect(snapshot(state)).toEqual(final.view)
})

it('混戰自己先出局，跟看數百刻後仍保留本人淘汰瞬間', () => {
  const tape = new Recap()
  let state = createState(9, 'duel', undefined, 'harbor-1', 4)
  tape.remember(snapshot(state))
  for (let i = 0; i < 600; i++) {
    const next = step(state, { A: { move: { x: -1, y: 0 } } })
    state = next.state
    tape.remember(snapshot(state), next.events)
  }
  expect(tape.first).toBe(0)
  expect(tape.last).toBeLessThan(60)
  expect(tape.at(tape.last - 1).view.players[0].dead).toBeUndefined()
  expect(tape.at(tape.last).view.players[0].dead).toBe('fall')
  expect(tape.at(tape.last).view.result).toBeNull()
  expect(tape.at(tape.last).events).toContainEqual({ type: 'death', id: 'A', cause: 'fall', fallKind: 'walk' })
  expect(() => tape.at(599)).toThrow(RangeError)
})

it('回看急停與出局者只取指定刻及先前的公開快照，不依賴拖曳順序',()=>{
  let state=createState(29,'duel','C150','harbor-1',4)
  const tape = new Recap()
  tape.remember(snapshot(state))
  for(let t=1;t<=85;t++) {
    const result=step(state,{ A:t<=10?{move:{x:1,y:0}}:{}, B:{move:{x:1,y:0}} })
    state=result.state
    tape.remember(snapshot(state),result.events)
  }
  const first=tape.at(12).view.players[0]
  expect(first.vel).toEqual({x:0,y:0})
  for (const t of [12,17,10,12,25,14,85]) {
    tape.seek(t)
    expect(tape.marks().stopped.A).toBe(t>=12 && t<=20 ? 12/60 : undefined)
  }
  const ended=Array.from({length:86},(_,t)=>t).find(t=>tape.at(t).view.players[1].dead)!
  for (const t of [ended+3,ended,ended-1,ended,ended+1]) {
    tape.seek(t)
    expect(tape.marks().eliminated).toEqual(t===ended?['B']:[])
  }
})
