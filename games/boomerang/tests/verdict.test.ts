import { describe, expect, it } from 'vitest'
import type { Cause, FallKind, Result, Seat } from '../core/types.ts'
import { verdict } from '../ui/verdict.ts'

const label = (id: Seat) => ({ A: '你', B: '鉚釘', C: '焰尾', D: 'D 皮普' })[id]
const defeat = (cause: Cause, how?: FallKind, classic = false) =>
  verdict({ winner: 'B', reason:cause, deaths:[{ id:'A',cause }] },false,classic,how ? { A:how } : {},label)

describe('單機終局提示',()=>{
  it('照實際死因提示反制，不把揮砍說成能格擋刀刃',()=>{
    expect(defeat('out').tip).toContain('持鏢')
    expect(defeat('back').tip).toContain('回程')
    expect(defeat('slash').tip).toContain('揮空')
    expect(defeat('kick').tip).toContain('空手')
    expect(defeat('collapse').tip).toContain('預警')
    expect(defeat('fall','body').tip).toContain('窄路')
    expect(defeat('fall','dash').tip).toContain('叉號')
    expect(defeat('fall','walk').tip).toContain('煞車')
  })
  it('混戰讀實際勝者和本人結果，死亡清單換序不更改摘要',()=>{
    const end: Result = { winner:'D',reason:'out',deaths:[
      { id:'A',cause:'back' },{ id:'B',cause:'kick' },{ id:'C',cause:'out' },
    ] }
    const first = verdict(end,true,false,{},label)
    expect(first.detail).toBe('D 皮普勝出 · 你被回程鏢擊中')
    expect(first.tip).toContain('回程')
    expect(verdict({...end,deaths:[...end.deaths].reverse()},true,false,{},label)).toEqual(first)
    expect(verdict({...end,winner:null,reason:'time',deaths:end.deaths.slice(0,2)},true,false,{},label).detail)
      .toBe('時間到，2 人存活 · 你被回程鏢擊中')
  })
  it('經典、暫停、本人勝利時不顯示反制建議，雙殺保留兩個死因',()=>{
    expect(defeat('fall','dash',true)).toEqual({ title:'落敗',detail:'你衝刺時跌出地面',tip:'' })
    expect(verdict(null,false,false,{},label).tip).toBe('')
    expect(verdict({winner:'A',reason:'out',deaths:[{id:'B',cause:'out'}]},false,false,{},label))
      .toEqual({ title:'勝利',detail:'對手被去程鏢擊中',tip:'' })
    const result = verdict({winner:null,reason:'double',deaths:[
      {id:'A',cause:'out'},{id:'B',cause:'slash'},
    ]},false,false,{},label)
    expect(result.detail).toBe('你被去程鏢擊中、對手被揮砍命中')
  })
})
