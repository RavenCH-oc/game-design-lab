import type { Cause, Event, Move, Seat } from '../core/types.ts'

export const moves: Record<Move,string> = {
  throw:'投擲', recall:'召回', slash:'揮砍', kick:'踢擊', dash:'衝刺',
}

const outcome: Record<Cause,string> = {
  out:'中去程鏢', back:'中回程鏢', slash:'遭揮砍', kick:'被踢落', fall:'跌落', collapse:'隨地面塌陷', leave:'離席',
}

export function describe(event: Extract<Event,{ id:Seat }>) {
  if (event.type==='death') return outcome[event.cause]
  if (event.type==='action') return event.kind==='throw' ? '蓄力' : moves[event.kind]
  if (event.type==='impact') return event.phase==='out' ? '去程命中' : '回程命中'
  return {
    turn:'主動折返', catch:'接鏢', launch:'出手', pickup:'拾鏢', recalled:'收回鏢', parry:'格擋成功', wall:'撞柱',
    push:'踢中', land:'落地', shore:'彈回岸邊', interrupt:'召回中斷', recallRejected:'召回失敗',
  }[event.type]
}
