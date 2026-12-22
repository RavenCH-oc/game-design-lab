import { createBot, createState, recordReplay, replay, step, view } from './index.ts'
import type { Frame } from './index.ts'

let state = createState(42, 'throw')
const frames: Frame[] = []
const bot = createBot(7, 'still')
while (!state.result) {
  const input = state.tick ? {} : { action: { kind: 'throw', dir: { x: 1, y: 0 } } }
  const next = step(state, { A: input, B: bot(view(state, 'B')) })
  frames.push(next.frame)
  state = next.state
}
const verified = replay(recordReplay(state, frames))
console.log(verified.state.tick, verified.state.result?.winner, verified.state.result?.reason)
