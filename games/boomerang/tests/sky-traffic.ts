import assert from 'node:assert/strict'
import { canStart, createBot, createTerrain, other, player, recordReplay, replay, settings, step, view,
  type Difficulty, type DuelSeat, type Event, type Fighter, type Frame, type Input } from '../index.ts'
import { dist, length, scale, sub, unit } from '../core/geometry.ts'
import { skyRegion } from '../core/sky.ts'
import { expand } from '../record.ts'

export const routes = ['north','south','relay','chase','exit','warning','retreat'] as const
type Route = typeof routes[number]

// 只送公開介面接受的操作。先把角色帶到要觀察的起點，再由原 AI 接過一席。
// 被追者不反擊，只在追趕案例於固定刻離開中島，兩側換邊時所有位置與方向半轉。
function script(route: Route, self: boolean, p: Fighter, tick: number, sign: number): Input {
  const move = (x: number,y=0) => {
    const goal = {x:x*sign,y:y*sign}, distance = dist(p.pos,goal)
    return distance>0.006 ? {move:scale(unit(sub(goal,p.pos)),Math.min(1,6*distance))} : {}
  }
  const dash = (x: number): Input => ({action:{kind:'dash',dir:{x:x*sign,y:0}}})
  if (route === 'north' || route === 'south') return move(self?-6.5:6.5,route==='north'?-4.9:4.9)
  if (route === 'warning') return self ? move(tick<100?-6.5:-1.5,-4.225) : move(5)
  if (self) {
    if (route !== 'exit' || tick<50) return move(-4.5)
    return tick===50 ? dash(1) : move(0)
  }
  if (route === 'chase' || route === 'retreat') {
    if (tick<50) return move(4.5)
    if (tick===50) return dash(-1)
    if (tick<220) return move(1.5)
    if (tick===220) return dash(1)
    if (route==='retreat' && tick>=245) return move(8.7,4)
  }
  return move(8.7)
}

export function traffic(route: Route, mode: Difficulty, hero: DuelSeat) {
  const seed = 21000, strategy = 830001, rival = other(hero), sign = hero==='A'?1:-1
  const handoff = route==='warning' ? 2400 : route==='chase' || route==='retreat' ? 190 : 120
  const bot = createBot(strategy,mode), frames: Frame[] = [], history: Event[][] = [], states: string[] = []
  const dashes: number[] = [], lands: number[] = [], origins: string[] = [], places: string[] = []
  let s = createTerrain(seed,'sky-1',2)
  while (!s.result && s.tick<handoff+480) {
    const p = player(s,hero), q = player(s,rival), ai = s.tick>=handoff
    const a = ai ? bot(view(s,hero)) : script(route,true,p,s.tick,sign)
    const b = script(route,false,q,s.tick,sign)
    for (const [actor,input] of [[p,a],[q,b]] as const) {
      if (input.move) assert.ok(length(input.move)<=1+1e-9)
      if (input.aim) assert.ok(length(input.aim)>1e-9 && length(input.aim)<=1+1e-9)
      if (input.action) {
        assert.ok(canStart(actor,input.action.kind))
        assert.ok(length(input.action.dir)>1e-9 && length(input.action.dir)<=1+1e-9)
      }
    }
    const n = step(s,{[hero]:a,[rival]:b})
    s = n.state
    frames.push(n.frame)
    history.push(n.events)
    states.push(JSON.stringify(s))
    if (ai) for (const e of n.events) {
      if (e.type==='action' && e.id===hero && e.kind==='dash') {
        const from = skyRegion(p.pos)
        assert.ok(from)
        origins.push(from)
        dashes.push(s.tick)
      }
      if (e.type==='land' && e.id===hero) {
        assert.equal(e.how,'safe')
        assert.equal(s.tick-dashes.at(-1)!+1,settings.duration)
        const region = skyRegion(player(s,hero).pos)
        assert.ok(region && region!==origins.at(-1))
        places.push(region)
        lands.push(s.tick)
      }
    }
  }
  const destination = hero==='A' ? 'right' : 'left'
  assert.equal(origins.length,places.length)
  assert.deepEqual(origins,[route==='exit'?'center':hero==='A'?'left':'right',...places.slice(0,-1)])
  if (route==='north' || route==='south') assert.deepEqual(places,[destination])
  if (route==='chase' || route==='warning') assert.equal(places[0],'center')
  else assert.equal(places.at(-1),destination)
  if (route==='retreat') assert.deepEqual(places,['center',destination])
  if (route==='relay' && (mode==='normal' || mode==='easy')) assert.deepEqual(places,['center',destination])
  if (route==='exit') assert.ok(dashes[0]! - 51 >= settings.cooldown)
  for (let i=1; i<dashes.length; i++) assert.ok(dashes[i]!-dashes[i-1]! >= settings.cooldown)
  assert.equal(s.result?.winner,hero)

  const full = recordReplay(s,frames), {frames:raw,...header} = full
  const changes = raw.flatMap((f,i)=>i && JSON.stringify(f)===JSON.stringify(raw[i-1]) ? [] : [[i,f]])
  const packed = { ...header, ticks:s.tick, changes, result:s.result }
  for (const form of [full,packed]) {
    const recording = expand(JSON.parse(JSON.stringify(form)))
    const restored = replay(recording)
    assert.equal(JSON.stringify(restored.state),states.at(-1))
    assert.equal(JSON.stringify(restored.events),JSON.stringify(history))
    let prior = createTerrain(seed,'sky-1',2)
    for (const [i,f] of recording.frames.entries()) {
      const next = step(prior,f)
      assert.equal(JSON.stringify(next.state),states[i])
      assert.equal(JSON.stringify(next.events),JSON.stringify(history[i]))
      prior = next.state
    }
  }
  return { packed, row:{ route,mode,hero,seed,strategy,handoff,dashes:dashes.join('|'),lands:lands.join('|'),
    origins:origins.join('|'),places:places.join('|'),ticks:s.tick,reason:s.result.reason } }
}
