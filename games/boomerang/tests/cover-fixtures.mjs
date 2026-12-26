// 只靠合法移動和動作重現，讓測試頁經由戰例走打包版的同一條繪圖路徑。
import { createState, step, recordReplay } from '../index.ts'
export function play(map, start, control) {
  let game=createState(525,start,'C150',map)
  const frames=[], events=[]
  while (!game.result) {
    const out=step(game,{A:control(game.tick+1)})
    game=out.state
    if (out.events.length) events.push([game.tick,out.events,game.players[0]])
    frames.push(out.frame)
  }
  return { record:{...recordReplay(game,frames),result:game.result,ticks:game.tick}, events }
}
export function thrown(portrait) {
  return play('harbor-1',portrait?'block':'duel',t=>{
    if (portrait) {
      if (t<=27) return {move:{x:1,y:0}}
      if (t===36) return {action:{kind:'throw',dir:{x:-1,y:0}}}
    } else {
      if (t<=54) return {move:{x:0,y:-1}}
      if (t>=60 && t<=99) return {move:{x:1,y:0}}
      if (t===110) return {action:{kind:'throw',dir:{x:0,y:1}}}
    }
    if(t===160) return {action:{kind:'recall',dir:{x:1,y:0}}}
  })
}
export function combo(kick) {
  return play('harbor-1','block',t=>{
    if (kick && t===1) return {action:{kind:'throw',dir:{x:0,y:-1}}}
    if (t===20) return {action:{kind:'dash',dir:{x:0,y:1}}}
    if (t===28) return {action:{kind:kick?'kick':'slash',dir:{x:1,y:0}}}
  })
}
