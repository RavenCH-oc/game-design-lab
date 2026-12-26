import { createState, recordReplay, step } from '../index.ts'
import type { Frame, Input, Move, Vec } from '../index.ts'

const east = { x:1,y:0 }, west = { x:-1,y:0 }, south = { x:0,y:1 }, north = { x:0,y:-1 }
const act = (kind: Move, dir: Vec): Input => ({action:{kind,dir}})
export const moments = {
  launch: [9,13,14], quick: [18,23,25], late: [20,25,27], pickup: [43,48,50], parry: [24,33,34],
} as const
export type Case = keyof typeof moments

// 只換投擲後的瞄準或近戰出招的左右偏角，兩組物理位置、事件刻和勝負相同。
// 踢到人會在判定刻清除 stance，late 與 parry 還會在命中前改瞄。
export function motionInput(kind: Case, t: number, sign: 1 | -1) {
  let A: Input = {aim:north}, B: Input = {}
  const angle = {x:.6,y:.8*sign}
  if (kind === 'launch') {
    A = t === 1 ? act('throw',east) : {aim:sign===1 ? east : west}
  } else if (kind === 'parry') {
    if (t === 1) B = act('throw',west)
    if (t === 18) A = act('slash',angle)
  } else if (kind === 'pickup') {
    if (t === 1) A = act('throw',east)
    if (t === 18) B = act('slash',west)
    if (t >= 21 && t <= 34) B.move = west
    if (t === 43) A = act('kick',angle)
    if (t >= 26) A.move = east
  } else {
    if (t === 1) A = act('throw',south)
    if (t === 10) A = act('dash',east)
    if (t === 18) A = act('kick',angle)
  }
  if (t > 55) A = {move:south}
  return {A,B}
}
export function motionRecord(kind: Case, sign: 1 | -1) {
  const start = kind === 'launch' ? 'throw' : kind === 'quick' || kind === 'pickup' ? 'dash' : 'block'
  let state = createState(7,start,'C150','harbor-1')
  const frames: Frame[] = []
  while (!state.result) {
    const next = step(state, motionInput(kind,state.tick+1,sign))
    frames.push(next.frame)
    state = next.state
  }
  return {...recordReplay(state,frames),result:state.result,ticks:state.tick}
}
