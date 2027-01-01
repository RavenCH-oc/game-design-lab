import type { Cause, Death, FallKind, Result, Seat } from '../core/types.ts'

const causes: Record<Cause, string> = {
  out: '被去程鏢擊中', back: '被回程鏢擊中', slash: '被揮砍命中',
  kick: '被踢落浮島', fall: '跌出地面', collapse: '隨地面塌陷', leave: '離席淘汰',
}

const response: Record<Cause, string> = {
  out: '持鏢時朝來鏢揮砍，或向側面閃開',
  back: '避開飛鏢和投手之間的回程路線',
  slash: '拉開距離，等對手揮空再靠近',
  kick: '背後留空地，別讓空手對手貼身',
  collapse: '看見紅色預警就往島內移動',
  fall: '靠近岸邊前先放手，留點煞車距離',
  leave: '',
}

export function verdict(result: Result | null, four: boolean, classic: boolean,
  falls: Partial<Record<Seat, FallKind>>, label: (id: Seat) => string) {
  if (!result) return { title: '已暫停', detail: '按繼續回到戰場', tip: '' }
  const { winner, deaths, reason } = result
  const title = winner === 'A' ? '勝利' : winner ? '落敗' : '平手'
  const explain = ({ id, cause }: Death) => {
    const how = falls[id]
    const prefix = how ? { walk: '步行時', dash: '衝刺時', body: '因互推' }[how] : ''
    return (!four && id !== 'A' ? '對手' : label(id)) + prefix + causes[cause]
  }
  const mine = deaths.find(d => d.id === 'A')
  // 混戰的死亡清單按席位排列，不能從陣列先後推測名次或擊殺者。
  const group = winner ? winner === 'A' ? '你是最後的生還者' : label(winner) + '勝出' :
    reason === 'time' ? '時間到，' + (4 - deaths.length) + ' 人存活' : '全員出局'
  const detail = four && !classic ? group + (mine ? ' · ' + explain(mine) : '') :
    !classic && reason === 'time' ? '時間到，兩人仍在場' :
    deaths.map(explain).join('、') + (reason === 'time' ? '　時間到平手' : '')
  let tip = ''
  if (mine && !classic) {
    tip = response[mine.cause]
    if (mine.cause === 'fall' && falls.A === 'dash') tip = '衝刺先看落點，避開叉號'
    if (mine.cause === 'fall' && falls.A === 'body') tip = '在窄路相遇時，先往島內讓開'
  }
  return { title, detail, tip }
}
