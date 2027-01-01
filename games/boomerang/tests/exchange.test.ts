import { expect,it } from 'vitest'
import { createState, step } from '../index.ts'
import { Exchange } from '../ui/exchange.ts'
import { runTrial, type Trial } from './arena-link.ts'

function summary(trace:Exchange) {
  const {title,note,rows,footer}=trace.read()
  return [title,note,...rows.map(r=>r.time+'　'+r.name+' '+r.text),footer].filter(Boolean).join('\n')
}

function capture(mode:Trial['mode'],exercise:Trial['exercise'],wait:number,attacker:Trial['attacker']='A') {
  const trace=new Exchange()
  const trial={mode,exercise,wait,attacker,link:{rtt:150,kind:'even' as const}}
  const result=runTrial(trial,true,trace)
  const before=runTrial(trial,true)
  expect(result).toEqual(before)
  return { text:summary(trace), row:result.row, guard:trace.read().guard }
}

it('同一按鍵在兩種模式都只有收到格擋事件才列為格擋成功，正反席位相同',()=>{
  for (const seat of ['A','B'] as const) for (const mode of ['D+','B'] as const) {
    const { text,row,guard }=capture(mode,'windup',10,seat)
    expect(guard).toBe('')
    expect(row.parry).toBe(50)
    expect(text).toContain('送出 揮砍')
    expect(text).toContain('畫面 揮砍')
    expect(text).toContain('收到 第 47 刻 揮砍')
    expect(text).toContain('收到 第 50 刻 格擋成功')
    expect(text.indexOf('畫面')<text.indexOf('收到')).toBe(mode==='D+')
  }
})

it('格擋太晚時 D+ 先畫，遊戲以第 53 刻去程命中結束，不憑畫面臆測招式生效',()=>{
  for (const mode of ['D+','B'] as const) {
    const { text,row,guard }=capture(mode,'windup',17)
    expect(guard).toBe((mode==='D+'?'畫面已顯示揮砍':'已送出揮砍')+'。\n第 53 刻中鏢前，未收到伺服器的揮砍事件。')
    expect(row.bPress).toBe(49)
    expect(row.bServer).toBe(-1)
    expect(text.includes('畫面 揮砍')).toBe(mode==='D+')
    expect(text).toContain('送出 揮砍')
    expect(text).toContain('收到 第 53 刻 中去程鏢')
    expect(text).not.toContain('格擋成功')
    expect(text).not.toMatch(/收到 .*揮砍/)
  }
})

it('一刀只有七刻，包含起手刻，正面條件不當作已確認的死因',()=>{
  for (const cause of ['out','back'] as const) for (const hit of [50,56,57,79]) {
    const trace=new Exchange()
    trace.sent('slash',0,0)
    trace.receive([{type:'action',id:'A',kind:'slash'}],50,20)
    trace.receive([{type:'death',id:'A',cause}],hit,20+(hit-50)*17)
    expect(trace.read().guard).toBe(hit>56?'揮砍有效至第 56 刻，第 '+hit+' 刻中鏢。':
      '第 '+hit+' 刻中鏢時仍在揮砍。\n格擋只保護正面，請檢查來鏢方向。')
  }
})

it('斷流、漏掉開頭、多次揮砍、已格擋另一支鏢或其他死因都不猜對應動作',()=>{
  for (const reason of ['gap','old','many','parry','other','none']) {
    const trace=new Exchange()
    if (reason==='gap') trace.gap()
    if (reason==='old') for(let t=0;t<12;t++) trace.sent('dash',0,t)
    if (reason==='many') trace.sent('slash',0,25)
    if (reason!=='none') trace.sent('slash',0,60)
    if (reason==='parry') trace.receive([{type:'parry',id:'A'}],49,70)
    trace.receive([{type:'death',id:'A',cause:reason==='other'?'slash':'back'}],50,80)
    expect(trace.read().guard,reason).toBe('')
  }
})

it('同刻互斬同列兩個事件，B 直接收終局時不補畫面紀錄',()=>{
  for (const mode of ['D+','B'] as const) {
    const { text,row }=capture(mode,'slash',0)
    expect(row.victor).toBe('tie')
    expect(text.match(/收到 第 51 刻/g)).toHaveLength(2)
    expect(text.includes('畫面 揮砍')).toBe(mode==='D+')
    const dash=capture(mode,'evade',10)
    expect(dash.text).toContain('收到 第 47 刻 衝刺')
    expect(dash.text).toContain('收到 第 58 刻 落地')
  }
})

it('只有本人的公開事件與姿勢變化，出局後的跟看不改寫紀錄',()=>{
  const trace=new Exchange(), self=createState(1).players[0]
  expect(summary(trace)).toBe('')
  trace.sent('kick',45.8,1000)
  self.stance={kind:'kick',dir:{x:0,y:1},left:4}
  for (let i=0;i<25;i++) trace.frame(self,1002+i)
  trace.receive([{type:'action',id:'A',kind:'kick'},{type:'push',id:'A'},{type:'parry',id:'B'}],71,1040)
  trace.gap()
  trace.receive([{type:'death',id:'A',cause:'kick'}],87,1500)
  const text=summary(trace)
  expect(text.match(/畫面 踢擊/g)).toHaveLength(1)
  expect(text).toContain('按下後 46 ms')
  expect(text).toContain('+40 ms　收到 第 71 刻 踢中')
  expect(text).not.toContain('格擋成功')
  expect(text).toContain('紀錄可能不全')
  expect(text).toContain('+500 ms　收到 第 87 刻 被踢落')
  trace.sent('recall',0,1510)
  trace.frame(self,1515)
  trace.receive([{type:'death',id:'D',cause:'fall'}],93,1600)
  expect(summary(trace)).toBe(text)
})

it('限制最近 12 筆並以保留下來的第一筆重新計時',()=>{
  const trace=new Exchange()
  trace.sent('throw',0,100)
  for (let t=1;t<=12;t++) trace.receive([{type:'recallRejected',id:'A',reason:'moving'}],t,t*10+100)
  const text=summary(trace)
  expect(text).not.toContain('送出')
  expect(text.match(/收到/g)).toHaveLength(12)
  expect(text).toContain('+0 ms　收到 第 1 刻 召回失敗')
  expect(text).toContain('+110 ms　收到 第 12 刻 召回失敗')
})

it('衝刺還有三刻時已能看見銜接的揮砍與踢擊，落地不重複記錄',()=>{
  for (const kind of ['slash','kick'] as const) {
    let state=createState(525,'block','C150','harbor-1')
    const trace=new Exchange()
    for(let t=1;t<=36;t++) {
      state=step(state,{A:{
        action:t===1 && kind==='kick' ? {kind:'throw',dir:{x:0,y:-1}} :
          t===20 ? {kind:'dash',dir:{x:0,y:1}} :
          t===28 ? {kind,dir:{x:1,y:0}} : undefined,
      }}).state
      const self=state.players[0]
      trace.frame(self,t)
      if (t===28) {
        expect(self.dash?.left).toBe(3)
        expect(self.stance?.kind).toBe(kind)
        expect(trace.read().rows.at(-1)?.text).toBe(kind==='slash'?'揮砍':'踢擊')
      }
    }
    expect(trace.read().rows.map(row=>row.text)).toEqual(kind==='slash'?['衝刺','揮砍']:['投擲','衝刺','踢擊'])
  }
})
