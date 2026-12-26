import { expect, it } from 'vitest'
import { readLaunch, launchQuery } from '../ui/launch.ts'

it('局前與圖鑑共用五個玩法、七種對手，僅傳回已知選項',()=>{
  for (const game of ['duel','royale','throw','block','dash']) {
    for (const level of ['easy','normal','hard','master','sparring','still','fixed']) {
      const raw = new URLSearchParams({ game,level,actor:'ember',map:'aurora-1',view:'2d',other:'ignore' })
      const setup = readLaunch(raw)
      expect(setup).toEqual({ actor:'ember',map:'aurora-1',game,level,flat:true })
      const next = launchQuery(setup)
      expect(next).not.toContain('other')
      expect(readLaunch(new URLSearchParams(next))).toEqual(setup)
    }
  }
})

it('不認識或與原型鏈同名的網址參數沿用局前預設',()=>{
  for (const value of ['','constructor','__proto__','unlisted']) {
    const raw = new URLSearchParams({ actor:value, map:value, level:value, game:value, view:value })
    expect(launchQuery(readLaunch(raw))).toBe('actor=pip')
  }
})
