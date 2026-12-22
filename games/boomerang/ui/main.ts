import { createBot, createState, gameInfo, limit, player, settings as c, snapshot, step, view, warning } from '../index.ts'
import type { Cause, Fighter, Frame, Mode, Start, Vec } from '../index.ts'
import { arena } from './arena.ts'
import { controls, el } from './input.ts'

const canvas = document.querySelector('canvas')!
const display = arena(canvas)
const start = el<HTMLSelectElement>('start'), mode = el<HTMLSelectElement>('mode')
const panel = el('panel'), banner = el('banner'), go = el('go')
const tips = {
  duel: '擊中對手或把他推下浮島',
  throw: '瞄準紅方，去程與回程都能得分',
  block: '看準來鏢，在正面揮砍格擋',
  dash: '朝右衝過缺口，落地前接揮砍',
}
const causes: Record<Cause, string> = {
  out: '被去程鏢擊中', back: '被回程鏢擊中', slash: '被揮砍命中',
  kick: '被踢落浮島', fall: '跌出地面', collapse: '隨地面塌陷',
}
let seed = 41, state = createState(seed), world = snapshot(state), bot = createBot(seed)
let playing = false, slow = false, hitbox = false, trails = false, stepping = false
let frames: Frame[] = [], traces: Vec[][] = []
let last = 0, accumulated = 0
let note = '', until = 0

const input = controls(canvas, () => player(world, 'A'), () => player(world, 'B'),
  display.invert, () => playing && !!panel.hidden)

function show(id: string, text: string) {
  const node = el(id)
  if (node.textContent !== text) node.textContent = text
}
function pause() {
  playing = false
  accumulated = 0
  input.clear()
}
function reset(run: boolean) {
  pause()
  state = createState(++seed, start.value as Start)
  world = snapshot(state)
  bot = createBot(Math.imul(seed, 2654435761), mode.value as Mode)
  frames = []
  stepping = false
  traces = [[], [], [], []]
  until = 0
  note = ''
  panel.hidden = true
  playing = run
  last = performance.now()
}
function toggle() {
  if (world.result) reset(true)
  else if (playing) pause()
  else {
    panel.hidden = true
    stepping = false
    playing = true
    last = performance.now()
  }
}
function tick() {
  if (state.result) return
  const next = step(state, { A: input.consume(), B: bot(view(state, 'B')) })
  frames.push(next.frame)
  state = next.state
  world = snapshot(state)
  for (const e of next.events) {
    if (e.type === 'parry' || e.type === 'wall' || e.type === 'interrupt' || e.type === 'push') {
      note = (e.id === 'A' ? '你' : '對手') + { parry: '擋下來鏢', wall: '的鏢撞柱落地', interrupt: '的召回中斷', push: '踢中對方' }[e.type]
      until = state.tick + 48
    }
    if (e.type === 'land' && e.how === 'fix' && e.id === 'A') {
      note = '已修正落點'; until = state.tick + 48
    }
  }
  world.players.forEach((p, i) => {
    for (const j of [0, 1]) {
      const line = traces[i * 2 + j]!
      if (j && p.blade.phase === 'held') line.length = 0
      else line.push(j ? p.blade.pos : p.pos)
      if (line.length > 60) line.shift()
    }
  })
  if (state.result) pause()
}
function status(p: Fighter) {
  if (p.dash) return '衝刺中'
  if (p.stance) return { throw: '蓄力中', recall: '召回中', slash: '格擋中', kick: '踢擊中' }[p.stance.kind]
  return { held: '持鏢', out: '去程', hover: '停留', back: '回程', down: '鏢落地' }[p.blade.phase]
}
function paint() {
  const a = player(world, 'A'), b = player(world, 'B'), result = world.result
  const next = warning(world.tick)
  const ready = !world.tick && !playing
  const touch = getComputedStyle(el('docks')).display !== 'none'
  show('aState', status(a)); show('bState', status(b))
  el('aCd').style.width = (1 - a.cooldown / c.cooldown) * 100 + '%'
  el('bCd').style.width = (1 - b.cooldown / c.cooldown) * 100 + '%'
  show('time', String(Math.ceil((limit - world.tick) / gameInfo.hz)).padStart(2, '0'))
  show('stage', result ? '終局' : next ? '即將塌陷' : ready ? '準備' : !playing ? '暫停' : slow ? '慢放' : '剩餘秒數')
  show('throw', a.blade.phase === 'held' ? '投擲' : a.blade.phase === 'down' ? '召回' : '飛行中')
  show('melee', a.recovery > 1 ? (a.recovery / 60).toFixed(1) : a.blade.phase === 'held' ? '揮砍' : '踢擊')
  show('dash', a.cooldown > 1 ? (a.cooldown / 60).toFixed(1) : '衝刺')
  show('pause', playing ? 'Ⅱ' : '▷')
  go.hidden = playing
  el('advance').hidden = !stepping || !!result
  show('go', result ? '立即再戰' : ready ? start.value === 'duel' ? '開始對戰' : '開始練習' : '繼續')
  banner.hidden = !result && (playing || ready || !panel.hidden || stepping)
  if (!banner.hidden) {
    banner.querySelector('strong')!.textContent = result ? result.winner === 'A' ? '勝利' : result.winner ? '落敗' : '平手' : '已暫停'
    banner.querySelector('span')!.textContent = result ?
      result.deaths.map(d => (d.id === 'A' ? '你' : '對手') + causes[d.cause]).join('、') || '時間到，雙方存活'
      : '按繼續回到戰場'
  }
  const { name, bindings: k } = input
  const hint = [k.up, k.left, k.down, k.right].map(name).join('') + ' 移動　' +
    name(k.throw) + ' 投擲／召回　' + name(k.melee) + ' 近戰　' + name(k.dash) + ' 衝刺　' +
    name(k.direct) + ' 指定方向　' + name(k.cancel) + ' 取消'
  show('hint', hint)
  show('tip', input.canceled() ? '放開取消' : result ? '重開會清除本局操作' : stepping ? '第 ' + world.tick + ' 刻' :
    next ? '紅色區域即將塌陷，快往內移動' : until > world.tick ? note :
    a.blade.phase === 'down' ? '走近拾鏢或站定召回' : touch && playing ? '點按輔瞄，拖曳指定方向，拉遠取消' :
    input.manual() ? '○ 安全　◇ 修正　× 墜落' : tips[state.start])
  display.draw(world, { direction: input.direction(), dash: input.dashAim(), manual: input.manual(),
    canceled: input.canceled(), hitbox, trails }, traces)
}
function animate(now: number) {
  if (playing) {
    accumulated += Math.max(0, Math.min(250, now - last)) * (slow ? 0.25 : 1)
    while (playing && accumulated >= 1000 / gameInfo.hz) {
      accumulated -= 1000 / gameInfo.hz
      tick()
    }
  }
  last = now
  paint()
  requestAnimationFrame(animate)
}

go.onclick = toggle
el('pause').onclick = toggle
el('reset').onclick = () => reset(false)
start.onchange = () => {
  mode.value = start.value === 'duel' ? 'sparring' : start.value === 'block' ? 'fixed' : 'still'
  start.blur()
  reset(false)
}
mode.onchange = () => { mode.blur(); reset(false) }
el('menu').onclick = () => { pause(); panel.hidden = false }
el('close').onclick = () => { input.clear(); panel.hidden = true }
el('step').onclick = el('advance').onclick = () => { pause(); stepping = true; tick(); panel.hidden = true }
function flag(id: string, change: (value: boolean) => void) {
  const button = el(id)
  button.onclick = () => {
    const value = button.getAttribute('aria-pressed') !== 'true'
    button.setAttribute('aria-pressed', String(value))
    change(value)
  }
}
flag('slow', v => { slow = v })
flag('trails', v => { trails = v })
flag('hitbox', v => { hitbox = v })
window.addEventListener('blur', pause)
window.addEventListener('pagehide', pause)
document.addEventListener('visibilitychange', () => { if (document.hidden) pause() })
window.addEventListener('resize', () => input.clear())
reset(false)
requestAnimationFrame(animate)
