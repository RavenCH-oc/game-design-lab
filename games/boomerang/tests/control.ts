import type { RoomOptions } from '../room.ts'

// 同一套 1v1 研究需逐份比較舊回放，固定島嶼、模式和種子。試玩及實際 WS 重賽會換種子。
export const control: RoomOptions = {
  setup: { mapId: 'island-3', seats: 2, humans: 2, level: 'normal' },
  seed: 42, fixedSeed: true, mode: 'A',
}
