import { settings as c } from '../core/config.ts'
import type { Event, Fighter, Seat, Snapshot, Vec } from '../core/types.ts'
import { runThreshold, stopSeconds } from './recap.ts'

const lengths = { throw: c.windup, kick: c.kickTicks, slash: c.slashTicks, recall: c.recall }
type Pose = {
  action: 'throw' | 'kick' | 'parry' | 'catch' | 'fall'
  duration: number, time: number, dir?: Vec
}

// 只從公開事件與該刻快照記下短動作。預測畫面、後續改瞄都不能改寫已確認的攻擊方向。
export class Motions {
  private strikes = new Map<Seat, {dir: Vec, until: number}>()
  private poses = new Map<Seat, Pose>()

  clear() {
    this.strikes.clear()
    this.poses.clear()
  }

  observe(view: Snapshot, events: readonly Event[], time: number) {
    const { tick,players } = view
    // 重接或片段開頭可能只有施招中的快照。最後有效刻結算後姿勢會清空。
    for (const {id,stance} of players) {
      if (stance?.kind === 'kick' || stance?.kind === 'slash') {
        this.strikes.set(id,{dir:stance.dir,until:tick+stance.left})
      }
    }
    for (const e of events) {
      if (!('id' in e)) continue
      const id = e.id, p = players.find(f => f.id === id)
      if (!p) continue
      const pose = (action: Pose['action'], duration: number, dir?: Vec) => this.poses.set(id,{action,duration,time,dir})
      if (e.type === 'action') {
        this.poses.delete(id)
        // 同刻踢中時已無 stance。此時 face 仍是剛啟動的方向。
        if (!p.stance) this.strikes.delete(id)
      }
      if (e.type === 'death') pose('fall',0.55)
      if (e.type === 'parry' || e.type === 'push') {
        const strike = this.strikes.get(id)
        const dir = strike && strike.until >= tick ? strike.dir : p.face
        if (e.type === 'parry') pose('parry',0.16,dir)
        else pose('kick',0.1,dir)
      }
      if (e.type === 'launch') pose('throw',0.08,p.blade.dir)
      if (e.type === 'pickup' || e.type === 'catch' || e.type === 'recalled') {
        // 踢人同時拾鏢，手上立即出現武器，保留踢擊的身體動作。
        const previous = this.poses.get(id)
        if (previous?.action !== 'kick' || time - previous.time >= previous.duration) pose('catch',0.18)
      }
    }
  }

  sample(p: Fighter, time: number, facing: Vec, stopped: number, win: boolean, dead: boolean) {
    const {stance,dash} = p
    const pose = this.poses.get(p.id)
    const age = pose ? Math.max(0,time-pose.time) : Infinity
    // 回看以整刻換算秒數，剛好六刻時可能少最後一個浮點位。
    const flash = pose && age < pose.duration - 1e-9
    const running = Math.hypot(p.vel.x,p.vel.y) > runThreshold
    let dir = stance?.dir ?? dash?.dir ?? facing
    let action = running ? 'run' : 'idle', progress = time % 1
    if (dead) { action = 'fall'; progress = pose?.action === 'fall' ? Math.min(1,age/pose.duration) : 1 }
    else if (win) action = 'win'
    else if (flash && (!dash || dash.left <= c.chain) &&
        ((pose.action === 'parry' && (!stance || stance.kind === 'slash')) ||
        (pose.action === 'kick' && !stance))) {
      action = pose.action
      progress = age / pose.duration
      dir = pose.dir ?? dir
    } else if (stance) {
      action = stance.kind
      progress = 1 - stance.left / lengths[stance.kind]
    } else if (dash) { action = 'dash'; progress = 1 - dash.left / c.duration }
    else if (flash) { action = pose.action; progress = age / pose.duration; dir = pose.dir ?? dir }
    else if (!running && time - stopped < stopSeconds) { action = 'stop'; progress = (time - stopped) / stopSeconds }
    // 混戰出局時核心以 held 清理飛鏢，不能把它畫成拾回。
    return { action, progress, dir, held: !dead && p.blade.phase === 'held' }
  }
}
