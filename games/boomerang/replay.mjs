import { readFileSync } from 'node:fs'
import { deepStrictEqual } from 'node:assert'
import { replay } from './index.ts'

const record = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const changes = new Map(record.changes)
let frame
const frames = Array.from({ length: record.ticks }, (_, i) => {
  if (changes.has(i)) frame = changes.get(i)
  return frame
})
const { state } = replay({ ...record, frames })
deepStrictEqual(state.result, record.result)
console.log(state.tick, state.result)
