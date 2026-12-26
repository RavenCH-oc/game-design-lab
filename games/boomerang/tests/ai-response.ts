// 保留組結束後的機制診斷。樣本依已知風險篩選，反制席本身只用當刻視野。
import { mkdirSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { canStart, createBot, createState, player, recordReplay, replay, settings as c, step, view,
  type Event, type Frame, type Input, type Seat, type View } from '../index.ts'
import { dist, dot, length, scale, sub, sweep, unit, wall } from '../core/geometry.ts'
import { flight } from '../core/combat.ts'
import { aiRoot, readPressure, type PressureGame } from './ai-records.ts'

type Response = 'still' | 'walk' | 'slash' | 'dash' | 'slash-walk' | 'slash-dash'
const suite = process.argv[2] ?? 'response'
assert.ok(suite === 'response' || suite === 'follow')
const delays = [0, 6, 12, 18, 24]
const responses: Response[] = suite === 'response' ? ['walk', 'slash', 'dash'] : ['slash-walk', 'slash-dash']
const cases = readPressure().filter(g => g.mode === 'normal' && g.scenario === 'watch' && g.out > 0 && g.out < 126)
assert.equal(cases.length, 60)

function incoming({ self, world }: View) {
  const pos = player(world, self).pos
  for (const foe of world.players) {
    const b = foe.blade
    if (foe.id === self || foe.dead || b.phase !== 'out' || b.age !== 0) continue
    const ray = scale(b.dir, c.range)
    if (sweep(b.pos, ray, pos, c.radius + c.blade) >= wall(b.pos, ray, c.blade, world.mapId).time) continue
    const across = { x: -b.dir.y, y: b.dir.x }
    const dir = dot(pos, across) > 0 ? scale(across, -1) : across
    return { owner: foe.id, launch: world.tick, range: dist(b.pos, pos), dir }
  }
}

function response(kind: Response, delay: number) {
  let threat: ReturnType<typeof incoming>, sent = 0
  function choose(sight: View): Input {
    threat ??= incoming(sight)
    if (!threat || kind === 'still') return {}
    const { world, self } = sight
    let age = world.tick - threat.launch - delay
    let action: 'walk' | 'slash' | 'dash'
    if (kind === 'slash-walk' || kind === 'slash-dash') {
      if (age < c.slashTicks) action = 'slash'
      else {
        age -= c.slashTicks
        action = kind === 'slash-walk' ? 'walk' : 'dash'
      }
    } else action = kind
    if (age < 0 || age >= (action === 'walk' ? 18 : 1)) return {}
    sent ||= world.tick + 1
    if (action === 'walk') return { move: threat.dir }
    const dir = action === 'dash' ? threat.dir :
      unit(sub(player(world, threat.owner).blade.pos, player(world, self).pos))
    return { action: { kind: action, dir } }
  }
  return { choose, observed: () => ({ threat, sent }) }
}

function run(g: PressureGame, kind: Response, delay: number) {
  let s = createState(42, 'duel', 'C150', g.map, 4)
  const round = s.players.findIndex(p => p.id === g.focus)
  const spawn = new Map(s.players.map(p => [p.id, p.pos]))
  const control = response(kind, delay)
  const bots = s.players.map((_, i) => {
    const offset = (i + 4 - round) % 4
    const seed = (Math.imul(g.serial, 2654435761) + Math.imul(offset + 1, 2246822519)) >>> 0
    return offset ? createBot(seed, g.mode) : control.choose
  })
  const frames: Frame[] = [], events: Event[][] = []
  let parry = 0, out = 0, cause = '', illegal = 0
  while (!s.result) {
    const frame: Partial<Record<Seat, Input>> = {}
    for (const [i, p] of s.players.entries()) {
      if (p.dead) continue
      const input = bots[i]!(view(s, p.id)), cmd = input.action
      if (input.move && !(length(input.move) <= 1 + 1e-9)) illegal++
      if (cmd && (!canStart(p, cmd.kind) || !(Math.abs(length(cmd.dir) - 1) < 1e-9) ||
        cmd.kind === 'recall' && input.move && length(input.move))) illegal++
      frame[p.id] = input
    }
    const next = step(s, frame)
    if (kind === 'still' && next.state.tick === g.out) {
      // 多人 death 只記死因。另以出局前一刻核對剛好只有這把去程鏢會穿過靜止席。
      const target = player(s, g.focus)
      assert.deepEqual(target.pos, spawn.get(g.focus))
      const incoming = s.players.filter(p => {
        const b = p.blade
        if (p.dead || b.phase !== 'out') return false
        const delta = flight({ ...b }, p.pos)
        return sweep(b.pos, delta, target.pos, c.radius + c.blade) < wall(b.pos, delta, c.blade, g.map).time
      })
      assert.deepEqual(incoming.map(q => q.id), [control.observed().threat?.owner])
    }
    s = next.state
    frames.push(next.frame)
    events.push(next.events)
    for (const e of next.events) {
      if (e.type === 'parry' && e.id === g.focus) parry++
      if (e.type === 'death' && e.id === g.focus) { out = s.tick; cause = e.cause }
    }
  }
  const { threat, sent } = control.observed()
  assert.ok(threat)
  if (kind === 'still') {
    assert.equal(out, g.out)
    assert.equal(cause, 'out')
    assert.equal(s.tick, g.ticks)
    assert.equal(s.result.reason, g.reason)
    assert.equal(s.result.winner ? s.result.winner === g.focus ? 'W' : 'L' : 'D', g.result)
  }
  const checked = replay(JSON.parse(JSON.stringify(recordReplay(s, frames))))
  const mismatch = Number(JSON.stringify(events) !== JSON.stringify(checked.events) ||
    JSON.stringify(s) !== JSON.stringify(checked.state))
  const { owner, launch, range } = threat
  return { map: g.map, serial: g.serial, focus: g.focus, kind, delay, owner, launch, range: +range.toFixed(3),
    sameSide: Number(spawn.get(owner)!.x === spawn.get(g.focus)!.x), original: g.out, window: g.out - launch,
    sent, parry, out, cause, end: s.tick, reason: s.result.reason, win: Number(s.result.winner === g.focus),
    survive: Number(!out || out > g.out), later: Number(!out || out > g.out + 30), illegal, mismatch }
}

const plans = responses.flatMap(kind => delays.map(delay => ({ kind, delay })))
if (suite === 'response') plans.unshift({ kind: 'still', delay: 0 })
const rows = plans.flatMap(({ kind, delay }) => cases.map(g => run(g, kind, delay)))
const summary = plans.map(({ kind, delay }) => {
  const sample = rows.filter(r => r.kind === kind && r.delay === delay)
  const count = (k: 'sent' | 'parry' | 'survive' | 'later' | 'win' | 'illegal' | 'mismatch') =>
    sample.filter(r => r[k]).length
  return { kind, delay, n: sample.length, sent: count('sent'), parry: count('parry'), survive: count('survive'),
    later: count('later'), win: count('win'), illegal: count('illegal'), mismatch: count('mismatch') }
})
const folder = new URL('dist/' + suite + '/', aiRoot)
mkdirSync(folder, { recursive: true })
const keys = Object.keys(rows[0]!) as (keyof typeof rows[number])[]
writeFileSync(new URL('matches.csv', folder),
  [keys.join(','), ...rows.map(r => keys.map(k => r[k]).join(','))].join('\n') + '\n')
writeFileSync(new URL('summary.json', folder), JSON.stringify(summary) + '\n')
console.table(summary)
assert.ok(!summary.some(s => s.illegal || s.mismatch))
