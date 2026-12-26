import type { Event, Fighter, Move } from '../core/types.ts'
import { settings } from '../core/config.ts'
import { describe, moves } from './combat-text.ts'

// 三種觀察分開列出。封包 ack 不能識別緩衝招式是否成功，也不拿來推算伺服器時間。
// 不保留按鍵、瞄準方向、整個事件或快照。只在本局分頁記憶體保留本人最後 12 筆。
const sources = { sent:'送出', frame:'畫面', server:'收到' } as const
type Entry = { at:number, source:keyof typeof sources, text:string, mark?:'slash'|'parry'|'hit', tick?:number }

// 僅在本人中鏢且整段只送過一刀時解讀。多招、舊紀錄被截掉或漏包時不猜配對。
function guardNote(entries: Entry[]) {
  const hit=entries.at(-1)
  if (hit?.mark!=='hit' || hit.tick===undefined || entries.some(e=>e.mark==='parry')) return ''
  const cuts=entries.filter(e=>e.mark==='slash')
  if (cuts.filter(e=>e.source==='sent').length!==1) return ''
  const accepted=cuts.filter(e=>e.source==='server')
  if (accepted.length===0) {
    const seen=cuts.some(e=>e.source==='frame') ? '畫面已顯示揮砍' : '已送出揮砍'
    return seen+'。\n第 '+hit.tick+' 刻中鏢前，未收到伺服器的揮砍事件。'
  }
  const start=accepted[0]?.tick
  if (accepted.length!==1 || start===undefined || start>hit.tick) return ''
  const last=start+settings.slashTicks-1
  return last<hit.tick ? '揮砍有效至第 '+last+' 刻，第 '+hit.tick+' 刻中鏢。'
    : '第 '+hit.tick+' 刻中鏢時仍在揮砍。\n格擋只保護正面，請檢查來鏢方向。'
}
export class Exchange {
  private entries: Entry[] = []
  private seen?: Move
  private dashing = false
  private stopped = false
  private partial = false
  private trimmed = false

  private add(at: number, source: Entry['source'], text: string, mark?: Entry['mark'], tick?: number) {
    if (this.entries.length===12) {
      this.entries.shift()
      this.trimmed=true
    }
    this.entries.push({at,source,text,mark,tick})
  }

  sent(kind: Move, delay: number, at: number) {
    if (this.stopped) return
    this.add(at,'sent',moves[kind] + ' · 按下後 ' + Math.round(delay) + ' ms',kind==='slash'?kind:undefined)
  }

  frame(self: Fighter, at: number) {
    if (this.stopped || self.dead) return
    // 衝刺最後四刻可以接近戰。殘影和近戰扇形會在同一幀出現。
    if (self.dash && !this.dashing) this.add(at,'frame',moves.dash)
    this.dashing = !!self.dash
    const next = self.stance?.kind
    if (next && next!==this.seen) this.add(at,'frame',moves[next],next==='slash'?next:undefined)
    this.seen = next
  }

  receive(events: readonly Event[], tick: number, at: number) {
    if (this.stopped) return
    for (const e of events) {
      if (!('id' in e) || e.id!=='A') continue
      const mark=e.type==='death' && (e.cause==='out' || e.cause==='back') ? 'hit' :
        e.type==='action' && e.kind==='slash' ? 'slash' : e.type==='parry' ? 'parry' : undefined
      this.add(at,'server','第 ' + tick + ' 刻 ' + describe(e),mark,tick)
      if (e.type==='death') this.stopped = true
    }
  }

  gap() {
    if (this.stopped) return
    this.partial = true
    this.seen = undefined
    this.dashing = false
  }

  read() {
    const base = this.entries[0]?.at ?? 0
    const rows = this.entries.map(({ at,source,text }) => ({
      time:'+' + Math.round(at-base) + ' ms', source, name:sources[source], text,
    }))
    return {
      title:rows.length ? '本人最近動作 · 首筆為 0 ms' : '',
      note:this.partial ? '曾斷線或切到背景，紀錄可能不全' : '',
      guard:this.partial || this.trimmed ? '' : guardNote(this.entries),
      rows,
      footer:rows.length ? '畫面可能含預測。刻數取自伺服器事件。' : '',
    }
  }
}
