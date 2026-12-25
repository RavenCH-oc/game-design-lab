import { expect, it } from 'vitest'
import { createState, launchPreview, preview, snapshot, step, type Vec } from '../index.ts'
import { dist, sub, unit, zero } from '../core/geometry.ts'
import { outgoing } from '../ui/perspective.ts'
import { Presentation } from '../ui/presentation.ts'
import { onScreen, shotPreview } from '../ui/projection.ts'
import { flight, observe, recorder } from './guide-canvas.ts'

const right = { x:1,y:0 }
function close(actual:Vec,expected:Vec) { expect(dist(actual,expected)).toBeLessThan(1e-8) }

for (const mode of ['B','D','D+'] as const) {
  it(mode+' 的滿速出手點、連線與方向同幀，九刻距離不縮短',()=>{
    for (const fps of [60,120,240]) for (const jitter of [false,true]) for (const fixed of [false,true]) {
      const v = observe(mode,fps,jitter,fixed)
      expect(v.visible).toBe(v.frames)
      expect(v.range).toBeLessThan(1e-9)
      expect(v.jump).toBeLessThan(1e-9)
      expect(v.maxAimError).toBeLessThan(1e-9)
      expect(v.clipped).toBe(fixed ? 0 : v.frames)
    }
  })
  it(mode+' 的蓄力、飛鏢、回程尾跡、落鏢與文字跟隨同一條公開軌跡',()=>{
    const f = flight(mode,false)
    expect(f.phases).toEqual(['held','out','hover','back'])
    expect(f.tailError).toBe(0)
    if (mode!=='B') {
      expect(f.opposite).toBe(0)
      expect(f.freezes).toBe(0)
      expect(f.transition).toBeLessThan(0.05)
      expect(f.spinJump).toBeLessThan(0.3)
    }
    expect(flight(mode,true).phases).toEqual(['held','out','down'])
  })
}

for (const portrait of [false,true]) for (const tap of [false,true]) {
  it((portrait?'直式':'橫式')+(tap?'點投':'手瞄')+' 使用顯示位置，白短線等於放手送出的方向',()=>{
    const r = recorder(true,portrait)
    const w = snapshot(createState(42,'throw')), view = snapshot(w)
    view.players[0].pos.y += 0.27
    view.players[1].pos.y -= 0.5
    r.pointer('throw','down',20,20)
    const x = tap || portrait ? 20 : 100, y = !tap && portrait ? -60 : 20
    r.pointer('window','move',x,y)
    const g = r.draw(view,w)
    const line = r.lines.find(l=>l.dash===0.23)!.points
    const start = g.launch!.pos
    close(line[0]!,start)
    const visual = tap ? unit(sub(view.players[1].pos,start)) : right
    close(unit(sub(line[1]!,line[0]!)),visual)
    const shot = shotPreview(start,visual)
    const marker = onScreen(r.camera,start,shot.end,0.5*r.camera.zoom)
    if (marker.clipped) close(r.lines.find(l=>l.width===0.23)!.points[1]!,marker.pos)
    else close(r.arcs.find(a=>a.r===0.34)!.pos,marker.pos)
    const mark = r.lines.at(-1)!.points
    r.pointer('window','up',x,y)
    const cmd = r.input.consume().action!
    close(cmd.dir,tap ? unit(sub(w.players[1].pos,w.players[0].pos)) : right)
    close(unit(sub(mark[1]!,mark[0]!)),cmd.dir)
    close(outgoing('B',{action:cmd}).action!.dir,{x:-cmd.dir.x,y:-cmd.dir.y})
    expect(r.input.consume().action).toBeUndefined()
  })
}

it('Q 指定越坑採顯示起點，放開仍依權威滑鼠方向，急停與反向保留慣性',()=>{
  const r = recorder(), w = snapshot(createState(42,'dash')), v = snapshot(w)
  v.players[0].pos.y += 0.25
  const target = {x:4,y:3.25}
  r.mouse(target)
  r.key('KeyQ')
  const g = r.draw(v,w)
  const line = r.lines.find(l=>l.dash===0.14)!.points
  const hint = preview(v.players[0].pos,right,0)
  expect(hint.how).toBe('safe')
  close(line[0]!,v.players[0].pos)
  close(line.at(-1)!,hint.pos)
  close(r.arcs.find(a=>a.r===0.43)!.pos,hint.pos)
  r.key('KeyQ',false)
  const sent = r.input.consume().action!
  expect(sent.kind).toBe('dash')
  close(sent.dir,g.command!)
  close(sent.dir,unit(sub(target,w.players[0].pos)))
  const moving = snapshot(createState(42))
  moving.players[0].vel = {x:0,y:5}
  for (const move of [zero(),{x:0,y:-1}]) {
    if (move.y) r.key('KeyW')
    const p = r.draw(moving,w)
    close(p.launch!.pos,launchPreview(moving.players[0],move,0,'C150').pos)
    close(r.lines.find(l=>l.dash===0.23)!.points[0]!,p.launch!.pos)
  }
})

it('本機第 1188 刻的衝刺遇縮圈，不讀取落後的遠端刻，重設不殘留',()=>{
  const r = recorder(), w = snapshot(createState(42)), s = new Presentation()
  w.tick = 1185
  w.players[0].pos = {x:-5,y:0}
  s.receive('D+',w,[],0,0)
  s.sent(1,{},1)
  const v = s.draw(35,w)
  expect(s.localTick).toBe(1188)
  expect(v.tick).toBe(1185)
  r.mouse({x:-9,y:0})
  r.key('KeyQ')
  const options = r.draw(v,w,s.localTick)
  const before = preview(v.players[0].pos,options.dash,v.tick)
  const after = preview(v.players[0].pos,options.dash,s.localTick)
  expect(before.how).toBe('safe')
  expect(after.how).toBe('fall')
  close(r.lines.find(l=>l.dash===0.14)!.points.at(-1)!,after.pos)
  s.reset()
  expect(s.draw(40,w)).toBe(w)
  expect(s.localTick).toBe(w.tick)
})

it('撞柱標記在柱面，前搖結束等確認期間不重開預覽，離手及終局切段',()=>{
  const r = recorder(), s = new Presentation()
  let state = createState(42)
  const world = snapshot(state)
  r.mouse({x:0,y:0})
  const g = r.draw(world)
  const shot = shotPreview(g.launch!.pos,right)
  expect(shot.blocked).toBe(true)
  close(r.arcs.find(a=>a.r===0.21)!.pos,shot.end)
  s.receive('D',world,[],0,0)
  const cmd = {action:{kind:'throw' as const,dir:right}}
  s.sent(1,cmd,1)
  r.mouse({x:-6.5,y:4})
  const v = s.draw(145,world)
  expect(v.players[0].stance?.left).toBe(0)
  r.draw(v,world,s.localTick)
  close(r.lines.find(l=>l.dash===0.23)!.points[1]!,shot.end)
  for (let i=1;i<=9;i++) {
    const next = step(state,i===1?{A:cmd}:{})
    state = next.state
    if (i===9) s.receive('D',snapshot(state),next.events,1,150)
  }
  const after = s.draw(151,snapshot(state))
  r.draw(after)
  expect(r.labels).toContain('去')
  expect(r.lines.some(l=>l.dash===0.23)).toBe(false)
  after.result = {winner:null,reason:'time',deaths:[]}
  s.receive('D',after,[],1,160)
  r.draw(s.draw(161,after))
  expect(r.lines.some(l=>l.dash)).toBe(false)
})

it('滑鼠在預測位置與權威位置之間時，另畫反向的真正出招方向',()=>{
  const r = recorder(), w = snapshot(createState(42)), v = snapshot(w)
  v.players[0].pos.y = 0.3
  const mouse = {x:-6.5,y:0.15}
  r.mouse(mouse)
  const g = r.draw(v,w)
  close(g.direction,{x:0,y:-1})
  r.mouse(mouse,true)
  const sent = r.input.consume().action!
  close(sent.dir,{x:0,y:1})
  const mark = r.lines.at(-1)!.points
  close(unit(sub(mark[1]!,mark[0]!)),sent.dir)
})
