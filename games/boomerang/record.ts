import { limit } from './core/config.ts'
import type { Frame, Replay, Result } from './core/types.ts'

// 此處只還原儲存格式。版本、合法動作和終局仍由核心 replay 或 replayTimeline 核對。
type Recording = Replay & { ticks?: number, result?: Result | null }

// 原研究資料用索引 0 表示第 1 刻，未記錄的刻沿用上次動作。
// 核心 recordReplay 已有完整 frames，不能再以缺省的 changes 覆寫。
export function expand(source: unknown): Recording {
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw Error('回放必須為物件')
  const record = source as Partial<Replay> & { ticks:number, changes?:unknown }
  const { ticks, changes } = record
  if (Object.hasOwn(record, 'frames')) {
    if (Object.hasOwn(record, 'changes')) throw Error('一份回放只能選一種動作格式')
    return source as Recording
  }
  if (!Number.isInteger(ticks) || ticks < 0 || ticks > limit || !Array.isArray(changes) ||
      !Object.hasOwn(record, 'result')) throw Error('壓縮回放缺少刻數、動作或預期結果')
  const frames = Array<Frame>(ticks)
  let start = -1, action: Frame | undefined
  for (const entry of changes) {
    if (!Array.isArray(entry) || entry.length !== 2) throw Error('壓縮回放的動作格式錯誤')
    const [i, frame] = entry
    if (!Number.isInteger(i) || i <= start || i >= ticks || start < 0 && i !== 0) {
      throw Error('壓縮回放的索引須從 0 起，且逐筆遞增')
    }
    if (!frame || typeof frame !== 'object' || Array.isArray(frame)) throw Error('壓縮回放缺少該刻動作')
    if (action) frames.fill(action,start,i)
    start = i
    action = frame
  }
  if (ticks && start < 0) throw Error('壓縮回放第一刻沒有動作')
  if (action) frames.fill(action,start)
  return { ...record, frames } as Recording
}
