import type { Request, Update } from '../protocol.ts'
import type { Seat } from '../index.ts'

export type LobbyAction = Extract<Request,{type:'actor'|'map'|'select'|'ready'}>
type State = Pick<Update,'match'|'phase'|'revision'|'mode'|'setup'|'cast'|'forfeit'|'departed'|'ready'>

// 每條連線的伺服器限額是每秒 8 則控制訊息。一般訊息最多每 1.2 秒 6 則，
// 留餘量給主動離開與短時抖動。操作封包不經過候場佇列。
const span = 1200
export class LobbyActions {
  private recent: number[] = []
  private approval?: Extract<LobbyAction,{type:'ready'}>
  private pending = new Map<LobbyAction['type'],{action:LobbyAction,sent:boolean}>()
  reset() {
    this.recent = []
    this.approval = undefined
    this.pending.clear()
  }
  enter(now: number) {
    this.reset()
    this.recent.push(now)
  }
  private count(now: number) {
    while (this.recent.length && now-this.recent[0]! >= span) this.recent.shift()
    return this.recent.length
  }
  // 測延遲和切回分頁請求不應擠掉換圖或準備。
  optional(now: number) {
    if (this.count(now) >= 5) return false
    this.recent.push(now)
    return true
  }
  queue(action: LobbyAction) {
    if (this.pending.has(action.type) || (action.type === 'ready' && this.busy)) return
    if (action.type === 'ready') this.approval = action
    else this.pending.delete('ready')
    this.pending.set(action.type,{action,sent:false})
  }
  // 先前已同意或剛按下準備時若設定變動，只提醒本人再確認，不重送舊操作。
  needsConfirmation(match: string, revision: number) {
    return this.approval?.match === match && this.approval.revision !== revision
  }
  get busy() { return this.pending.size > 0 }
  choice<T extends LobbyAction['type']>(type: T) {
    return this.pending.get(type)?.action as Extract<LobbyAction,{type:T}> | undefined
  }
  flush(now: number, send: (action: LobbyAction) => void) {
    for (const item of this.pending.values()) {
      if (item.sent) continue
      if (this.count(now) >= 6) return Math.ceil(this.recent[0]!+span-now)
      this.recent.push(now)
      item.sent = true
      send(item.action)
    }
  }
  // 其他席的更新也會產生快照，必須等到自己的欄位生效才解鎖。
  receive(m: State, seat: Seat) {
    for (const [key,{action,sent}] of this.pending) {
      if (m.phase === 'play' || m.departed.length || m.forfeit || action.match !== m.match ||
          action.type === 'ready' && action.revision !== m.revision) {
        this.pending.delete(key)
      } else if (sent && (
        action.type === 'ready' && m.ready.includes(seat) ||
        action.type === 'map' && m.setup.mapId === action.mapId ||
        action.type === 'actor' && m.cast[seat] === action.actor ||
        action.type === 'select' && m.mode === action.mode
      )) this.pending.delete(key)
    }
  }
}
