import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { deepStrictEqual, strictEqual } from 'node:assert'
import { replay } from './index.ts'
import { expand } from './record.ts'

const detail = process.argv.includes('--events')
const files = process.argv.slice(2).filter(name => name !== '--events')
if (!files.length) throw Error('請使用 node games/boomerang/replay.mjs [--events] <回放.json> [其他回放.json]')
for (const path of files) {
  const record = expand(JSON.parse(readFileSync(path, 'utf8')))
  const { state, events } = replay(record)
  if (Object.hasOwn(record, 'ticks')) strictEqual(state.tick, record.ticks)
  if (Object.hasOwn(record, 'result')) deepStrictEqual(state.result, record.result)
  if (files.length > 1) console.log(basename(path))
  if (detail) for (const [i, batch] of events.entries()) {
    if (batch.length) console.log('第 ' + (i + 1) + ' 刻', JSON.stringify(batch))
  }
  console.log(state.tick, state.result)
}
