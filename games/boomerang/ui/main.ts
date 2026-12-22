import { canStart, createBot, createState, gameInfo, limit, player, settings as c, snapshot, step, view, warning } from '../index.ts'
import type { Cause, Fighter, Frame, Mode, Start, Vec } from '../index.ts'
import { arena } from './arena.ts'
import { controls, el } from './input.ts'
import { keyName, type Slot } from './bindings.ts'
import { skill } from './gesture.ts'

const canvas = document.querySelector('canvas')!
const compact = matchMedia('(pointer:coarse), (max-width:900px), (max-height:520px)')
let touch = false, portrait = false
function layout() {
  touch = compact.matches
  portrait = touch && innerHeight > innerWidth
  document.body.classList.toggle('touch', touch)
  document.body.classList.toggle('portrait', portrait)
  // 接近方形的橫向視窗，上下空間比左右充裕。只更換操作盤位置，方向維持橫式。
  const roomBelow = innerHeight >= 390 && innerWidth <= innerHeight * 1.6
  document.body.classList.toggle('bottomControls', touch && (portrait || roomBelow))
  const parent = el(touch ? 'phoneSetup' : 'quick')
  if (el('setup').parentElement !== parent) parent.prepend(el('setup'))
  const label = touch ? '暫停與設定' : '暫停或繼續'
  el('pause').title = label
  el('pause').setAttribute('aria-label', label)
}
layout()
const display = arena(canvas, el('field'))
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
let note = '', until = 0, tipUntil = 0
const introduced = new Set<Start>()
function lesson() {
  if (portrait && state.start === 'dash') return '朝上衝過缺口，落地前接揮砍'
  if (touch && state.start === 'duel') return '左手滑動，右手點按輔瞄或拖曳'
  return tips[state.start]
}
function introduce() {
  if (!touch || introduced.has(state.start)) return
  introduced.add(state.start)
  tipUntil = performance.now() + 4200
}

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
  tipUntil = 0
  if (run) introduce()
  last = performance.now()
}
function toggle() {
  if (world.result) reset(true)
  else if (playing) pause()
  else {
    if (!panel.hidden) input.clear()
    panel.hidden = true
    stepping = false
    playing = true
    introduce()
    last = performance.now()
  }
}
function tick() {
  if (state.result) return
  const next = step(state, { A: input.consume(), B: bot(view(state, 'B')) })
  frames.push(next.frame)
  state = next.state
  world = snapshot(state)
  input.sync()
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
function button(id: Slot, p: Fighter) {
  const b = el<HTMLButtonElement>(id), kind = skill(id, p.blade.phase)
  const wait = id === 'dash' ? p.cooldown : id === 'melee' ? p.recovery :
    p.stance?.kind === 'recall' ? p.stance.left : 0
  const total = id === 'dash' ? c.cooldown : id === 'melee' ? c.recovery : c.recall
  const title = kind ? { throw: '投擲', recall: '召回', kick: '踢擊', slash: '揮砍', dash: '衝刺' }[kind] : '飛行中'
  const label = b.querySelector('span')!, timer = b.querySelector('small')!
  const countdown = wait > 1 ? (Math.ceil(wait * 10 / gameInfo.hz) / 10).toFixed(1) : ''
  if (label.textContent !== title) label.textContent = title
  if (timer.textContent !== countdown) timer.textContent = countdown
  b.classList.toggle('alternate', kind === 'recall' || kind === 'kick')
  b.classList.toggle('cooling', wait > 1)
  // 暫時無法立刻施放時仍接受核心的緩衝請求。飛行中主鍵沒有可送出的招式。
  b.classList.toggle('unavailable', !kind || !canStart(p, kind))
  if (b.disabled !== !kind) b.disabled = !kind
  b.style.setProperty('--fill', !kind ? '0%' : wait > 1 ? (1 - wait / total) * 100 + '%' : '100%')
}
function paint() {
  const a = player(world, 'A'), b = player(world, 'B'), result = world.result
  const next = warning(world.tick)
  const ready = !world.tick && !playing
  show('aState', status(a)); show('bState', status(b))
  el('aCd').style.width = (1 - a.cooldown / c.cooldown) * 100 + '%'
  el('bCd').style.width = (1 - b.cooldown / c.cooldown) * 100 + '%'
  show('time', String(Math.ceil((limit - world.tick) / gameInfo.hz)).padStart(2, '0'))
  show('stage', result ? '終局' : stepping ? world.tick + ' 刻' : next ? '即將塌陷' : ready ? '準備' :
    !playing ? '暫停' : slow ? '慢放' : touch ? '秒' : '剩餘秒數')
  if (touch) for (const id of ['throw', 'melee', 'dash'] as const) button(id, a)
  show('pause', touch ? '' : playing ? 'Ⅱ' : '▷')
  go.hidden = playing || !panel.hidden
  el('advance').hidden = !stepping || !!result || !panel.hidden
  show('go', result ? '立即再戰' : ready ? start.value === 'duel' ? '開始對戰' : '開始練習' : '繼續')
  banner.hidden = !result && (playing || ready || !panel.hidden || stepping)
  if (!banner.hidden) {
    banner.querySelector('strong')!.textContent = result ? result.winner === 'A' ? '勝利' : result.winner ? '落敗' : '平手' : '已暫停'
    banner.querySelector('span')!.textContent = result ?
      result.deaths.map(d => (d.id === 'A' ? '你' : '對手') + causes[d.cause]).join('、') || '時間到，雙方存活'
      : '按繼續回到戰場'
  }
  show('resume', go.textContent!)
  show('lesson', lesson())
  if (!touch) {
    const k = input.bindings
    const hint = [k.up, k.left, k.down, k.right].map(keyName).join('') + ' 移動　' +
      keyName(k.throw) + ' 投擲／召回　' + keyName(k.melee) + ' 近戰　' + keyName(k.dash) + ' 衝刺　' +
      keyName(k.direct) + ' 指定方向　' + keyName(k.cancel) + ' 取消'
    show('hint', hint)
  }
  const active = input.active()
  show('tip', touch && !playing ? '' : input.canceled() ? '放開取消' : result ? '重開會清除本局操作' :
    stepping ? '第 ' + world.tick + ' 刻' : next ? '紅區即將塌陷，快往內移動' :
    until > world.tick ? note : a.blade.phase === 'down' ? '走近拾鏢或站定召回' :
    active === 'dash' ? '○ 安全　◇ 修正　× 墜落' :
    touch && active ? '放開施放，紅圈內放開取消' :
    touch && performance.now() > tipUntil ? '' : lesson())
  display.draw(world, { direction: input.direction(), dash: input.dashAim(), active,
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

function menu() {
  pause()
  panel.hidden = false
  panel.scrollTop = 0
}
go.onclick = el('resume').onclick = toggle
el('pause').onclick = () => touch ? menu() : toggle
el('reset').onclick = () => reset(false)
start.onchange = () => {
  mode.value = start.value === 'duel' ? 'sparring' : start.value === 'block' ? 'fixed' : 'still'
  start.blur()
  reset(false)
}
mode.onchange = () => { mode.blur(); reset(false) }
el('menu').onclick = menu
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
function resize() {
  const wasPortrait = portrait, wasTouch = touch
  layout()
  if (wasPortrait !== portrait || wasTouch !== touch) pause()
  else input.clear()
  display.resize()
}
window.addEventListener('resize', resize)
compact.addEventListener('change', resize)
window.screen.orientation?.addEventListener('change', pause)
window.addEventListener('orientationchange', pause)
reset(false)
requestAnimationFrame(animate)
