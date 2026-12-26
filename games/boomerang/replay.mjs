import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { deepStrictEqual, strictEqual } from 'node:assert'
import { limit, replay } from './index.ts'

// 原研究資料用索引 0 表示第 1 刻，未記錄的刻沿用上次動作。
// 核心 recordReplay 已有完整 frames，不能再以缺省的 changes 覆寫。
function expand(record) {
  const { ticks, changes } = record
  if (Object.hasOwn(record, 'frames')) {
    if (Object.hasOwn(record, 'changes')) throw Error('一份回放只能選一種動作格式')
    return record
  }
  if (!Number.isInteger(ticks) || ticks < 0 || ticks > limit || !Array.isArray(changes) ||
      !Object.hasOwn(record, 'result')) throw Error('壓縮回放缺少刻數、動作或預期結果')
  const frames = Array(ticks)
  let start = -1, action
  for (const entry of changes) {
    if (!Array.isArray(entry) || entry.length !== 2) throw Error('壓縮回放的動作格式錯誤')
    const [i, frame] = entry
    if (!Number.isInteger(i) || i <= start || i >= ticks || start < 0 && i !== 0) {
      throw Error('壓縮回放的索引須從 0 起，且逐筆遞增')
    }
    if (start >= 0) frames.fill(action,start,i)
    start = i
    action = frame
  }
  if (ticks && start < 0) throw Error('壓縮回放第一刻沒有動作')
  if (ticks) frames.fill(action,start)
  return { ...record, frames }
}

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
