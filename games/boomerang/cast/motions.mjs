import { settings, gameInfo } from '../core/config.ts'

// 只有「收勢」是離手後的顯示時間。出手刻數、近戰有效期都來自遊戲設定。
export const motions = {
  idle:   { name:'待機', ticks:222, loop:true },
  run:    { name:'跑步', ticks:26, loop:true },
  stop:   { name:'急停', ticks:8 },
  throw:  { name:'投擲', ticks:settings.windup, follow:5 },
  catch:  { name:'接鏢', ticks:11 },
  slash:  { name:'揮砍', ticks:settings.slashTicks },
  parry:  { name:'格擋', ticks:10 },
  kick:   { name:'踢擊', ticks:settings.kickTicks, empty:true },
  dash:   { name:'衝刺', ticks:settings.duration },
  recall: { name:'召回', ticks:settings.recall, empty:true },
  fall:   { name:'墜落', ticks:33 },
  win:    { name:'勝利', ticks:75, loop:true },
}

export const ticksOf = key => motions[key].ticks + (motions[key].follow ?? 0)
export function sample(key, tick) {
  const { ticks, follow, empty } = motions[key]
  const released = follow && tick >= ticks
  const progress = released ? (tick-ticks)/follow : tick/ticks
  return [key,progress,tick/gameInfo.hz,!empty && !released]
}
