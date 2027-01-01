import { deck, classic } from './deck.ts'
import { actors, levels, lineup, type Cast } from '../roster.ts'
import { hitLabels, hitTips, terrainMenu, terrainTitle, rematch, type TerrainChoice, type TerrainDemo } from './terrain-menu.ts'
import { createTerrain, getTerrain, isTerrainId } from '../index.ts'
import { online } from './online.ts'
import type { Bot, Event, LocalInput, Passage } from '../index.ts'
import { canTurn, rules, canStart, createBot, createState, gameInfo, limit, player, radii, settings as c, snapshot, step, view, warning } from '../index.ts'
import type { FallKind, Fighter, Mode, RecallReject, Seat, Start, Vec } from '../index.ts'
import { arena } from './arena.ts'
import { createRoyaleCandidate } from '../ai/royale-candidate.ts'
import { beyondReach, duelCaption, duelLab } from './duel-lab.ts'
import { masterInput } from './master.ts'
import { edgeExample } from './edge-example.ts'
import { heights, planeCaption, type Plane } from './plane.ts'
import { Recap } from './recap.ts'
import { review } from './review.ts'
import { redraw, watchResolution } from './redraw.ts'
import { verdict } from './verdict.ts'
import { getMap } from '../core/maps.ts'
import { controls, el, onTap, target } from './input.ts'
import { keyName, type Slot } from './bindings.ts'
import { skill } from './gesture.ts'
import { preferences } from './panel.ts'
import { rejectText, stopText } from './stats.ts'
import { shotPreview } from './projection.ts'
import { dist } from '../core/geometry.ts'

const canvas = el<HTMLCanvasElement>('board')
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
  const parent = el(touch || !classic ? 'phoneSetup' : 'quick')
  if (el('setup').parentElement !== parent) parent.prepend(el('setup'))
  const label = touch ? '暫停與設定' : '暫停或繼續'
  el('pause').title = label
  el('pause').setAttribute('aria-label', label)
}
layout()
const lobby = deck(touch, () => reset(false))
const display = arena(canvas, el('field'), !classic)
const drawFrame = redraw()
// 戰例與個人回看進出時，都清掉先前的改鍵模式、手勢和游標位置。
const instant = review(lobby.stage, () => { input.clear(); display.resize() })
const start = el<HTMLSelectElement>('start'), mode = el<HTMLSelectElement>('mode')
const panel = el('panel'), banner = el('banner'), go = el('go')
const tips = {
  duel: '擊中對手或把他推下浮島',
  throw: '瞄準紅方，去程與回程都能得分',
  block: '看準來鏢，在正面揮砍格擋',
  dash: '朝右衝過缺口，落地前接揮砍',
}
let seed = classic ? 41 : 42, state = createState(seed), world = snapshot(state)
let terrain: TerrainChoice | undefined
let terrainDemo: TerrainDemo | undefined
let following: Seat | undefined
let cast: Cast = lineup(), bots: Partial<Record<Seat, Bot>> = {}
let removed: number[] = []
const speeds = { match:false, practice:false }
function setSpeed(value?: boolean) {
  const group = !classic && state.start !== 'duel' ? 'practice' : 'match'
  slow = speeds[group] = value ?? speeds[group]
  for (const id of ['slow','pace']) el(id).setAttribute('aria-pressed',String(slow))
}
let playing = false, slow = false, hitbox = false, trails = false, stepping = false
let traces: Vec[][] = []
let lastPassages: Passage[] | undefined
let bounces: Partial<Record<Seat, { tick: number, path: Vec[] }>> = {}
let falls: Partial<Record<Seat, FallKind>> = {}
let feedback: { tone: 'good' | 'bad', message: string, until: number } | undefined
let last = 0, accumulated = 0
let note = '', until = 0, tipUntil = 0
const introduced = new Set<string>()
function lesson() {
  if (terrain) return getTerrain(terrain.id).hint
  if (world.players.length === 4) return '最後一人勝出 · 金色準星是點投目標'
  if (net.active) return touch ? '左手滑動，右手點投或拖放' : tips.duel
  if (!classic && state.start === 'block' && lobby.mode === 'fixed') return '原地等鏢到中線，朝對手揮砍'
  if (!classic && state.start === 'dash') return '朝對手衝刺，衝出就接揮砍'
  if (portrait && state.start === 'dash') return '朝上衝過缺口，落地前接揮砍'
  if (lab.plane) return '去回程看黃點，瞄準對手隊色圈內'
  if (!classic && (state.start==='throw' || state.start==='duel' && !touch)) return '去回程看黃點，瞄準對手腳圈內'
  if (touch && state.start === 'duel') return '左手滑動，右手點投或拖放'
  return tips[state.start]
}
function introduce() {
  const key = terrain ? terrain.id+'-'+terrain.seats+'-'+terrain.hitRule : world.players.length === 4 ? 'royale' : state.start
  if (!touch || introduced.has(key)) return
  introduced.add(key)
  tipUntil = performance.now() + 4200
}

const lab = duelLab(()=>{
  if (terrain || net.active || classic || lobby.royale() || world.tick || panel.hidden) return
  const scroll = panel.scrollTop
  reset(false)
  menu()
  panel.scrollTop = scroll
},()=>!terrain && !net.active && !classic && !lobby.royale() && !world.tick && !panel.hidden && !instant.active)
// 使用既有格擋練習的 4 m 出生點與靜止陪練，不改世界或角色位置。
el('rangePlane').onclick=()=>{
  if (terrain || classic || net.active || lobby.royale() || world.tick || panel.hidden || instant.active) return
  lobby.practice('block')
  mode.value='still'
  reset(false)
  menu()
  lab.enter()
}
function heightOf(mode?:Plane) {
  return mode && lobby.stage.generation ? heights[mode] : 0
}
function activePlane(): Plane | undefined {
  return terrain ? terrain.seats===2 ? 'P2' : undefined : lab.plane
}
const prefs = preferences(() => world.tick > 0 && !world.result, () => {
  cancelCase()
  if (!world.tick && !isTerrainId(state.mapId)) {
    state = !classic && !net.active && !lobby.royale() ?
      lab.begin(seed,start.value as Start,prefs.brake,lobby.map()) :
      createState(seed, state.start, prefs.brake, state.mapId, state.players.length === 4 ? 4 : 2)
    world = snapshot(state)
    instant.clear()
    if (!classic && !net.active) instant.remember(world)
  }
  input.clear()
})
const stats = prefs.stats
function flash(message: string, tone: 'good' | 'bad' = 'bad') {
  feedback = { tone, message, until: world.tick + (tone === 'good' ? 24 : 36) }
}
function rejected(why: RecallReject) {
  flash('召回未啟動 · ' + rejectText[why])
}
const input = controls(canvas, () => world, display.invert, () => (net.active ? net.playing : playing) && panel.hidden && !world.players[0].dead, prefs.controls, {
  use(source) { if (!net.active && !terrain) stats.use(source) },
  submit(kind, delay) {
    if (net.active) net.issued(kind,delay)
    else if (!terrain) stats.submit(kind,delay)
  },
  gesture(cancel) { if (!net.active && !terrain) stats.gesture(cancel) },
  rejected(why) { if (!net.active && !terrain) stats.rejected(why); rejected(why) },
  busy() { note = '已有待發招式'; until = world.tick + 30 },
}, () => net.submit(), point=>display.invert(point,false,heightOf(activePlane())))
const net = online({
  current() {
    return { actor: lobby.actor(), mapId: lobby.map(), level: lobby.difficulty(), royale: lobby.royale(), classic }
  },
  enter() {
    reset(false)
    document.querySelector('.red b')!.textContent = '對手'
  },
  leave() {
    document.querySelector('.red b')!.textContent = '陪練'
    reset(false)
  },
  clear: input.clear, onset: input.onset, consume: input.consume,
  apply(current, events, fresh, running, roster) {
    cast = roster
    const lost = !world.players[0].dead && current.players[0].dead
    world = current
    if (fresh) {
      following = undefined
      lobby.stage.reset()
      feedback = undefined
      falls = {}
      bounces = {}
      until = 0
      tipUntil = performance.now() + 4200
      input.clear()
    }
    if (!running || lost) input.clear()
    input.sync()
    present(events, fresh)
  },
})

function show(id: string, text: string) {
  const node = el(id)
  if (node.textContent !== text) node.textContent = text
}
function pause() {
  instant.pause()
  playing = false
  accumulated = 0
  input.clear()
}
function reset(run: boolean, choice?: TerrainChoice) {
  cancelCase()
  pause()
  instant.clear()
  lobby.sync()
  lobby.stage.reset()
  terrain = choice
  document.body.classList.toggle('terrain', !!terrain)
  const mapId = lobby.map(), multi = terrain ? terrain.seats===4 : lobby.royale()
  // 局前切換造型和畫質不應偷偷改變對局，重開已進行的局才換種子。
  if (classic || state.tick && !isTerrainId(state.mapId)) seed = (seed + 1) >>> 0
  following = undefined
  const local = !classic && !multi && !net.active && !terrain
  lab.prepare(local,lobby.mode,mapId,start.value as Start,!!lobby.stage.generation)
  prefs.lockSeries(!!lab.series || !!terrain)
  state = terrain ? createTerrain(terrain.seed, terrain.id, terrain.seats, terrain.hitRule) :
    local ? lab.begin(seed,start.value as Start,prefs.brake,mapId) : createState(seed, multi ? 'duel' : start.value as Start, prefs.brake,
    mapId === 'island-3' && !multi ? undefined : mapId, multi ? 4 : 2)
  world = snapshot(state)
  display.selectMap(world.mapId)
  if (!classic && !net.active) instant.remember(world)
  setSpeed()
  cast = lobby.cast
  bots = {}
  removed = []
  const trial = multi && !net.active && !terrain ? lobby.trial() : undefined
  for (const p of state.players.slice(1)) {
    const strategy = Math.imul(state.seed + (p.team - 2) * 947, 2654435761)
    const bot = trial ? createRoyaleCandidate(strategy,trial) : createBot(strategy, terrain?.level ?? lobby.mode)
    if (local && p.id==='B' && lab.master) {
      const input=masterInput(bot,p.id,lab.master)
      bots[p.id]=input.decide
      removed=input.removed
    } else bots[p.id]=bot
  }
  if (!terrain) stats.begin()
  feedback = undefined
  bounces = {}
  falls = {}
  stepping = false
  traces = Array.from({ length: 8 }, () => [])
  lastPassages = undefined
  until = 0
  note = ''
  panel.hidden = true
  playing = run
  if (run && terrain) input.consume()
  tipUntil = 0
  if (run) introduce()
  last = performance.now()
}
function toggle() {
  cancelCase()
  if (world.result) reset(true,terrain && rematch(terrain))
  else if (playing) pause()
  else {
    if (!panel.hidden) input.clear()
    // 定點練習用全新狀態，先消耗關閉面板的取消訊號，讓首刻投擲能與腳本對照。
    if (!world.tick && (terrain || lab.fixed || lab.series)) input.consume()
    panel.hidden = true
    stepping = false
    playing = true
    introduce()
    last = performance.now()
  }
}
function tick() {
  if (state.result) return
  const frame: Partial<Record<Seat, LocalInput>> = {}
  for (const p of state.players) if (!p.dead) {
    frame[p.id] = p.id === 'A' ? input.consume() : bots[p.id]!(view(state, p.id))
  }
  const trace: Passage[] | undefined = !classic && !net.active && state.players.length === 2 ? [] : undefined
  const next = step(state, frame, [], trace)
  lastPassages = trace
  if (state.players.length === 2 && !state.trial && !lab.fixed && !isTerrainId(state.mapId)) stats.tick({ ...prefs.controls, start: state.start, mode: mode.value as Mode, brake: state.brake, mapId: state.mapId },
    next.state.tick, next.frame.A, next.events)
  if (!state.players[0].dead && next.state.players[0].dead) input.clear()
  state = next.state
  world = snapshot(state)
  if (!classic && !net.active) instant.remember(world, next.events, trace)
  input.sync(state.pending.A?.command.kind)
  present(next.events)
  if (state.result) {
    if (!classic && state.start !== 'duel') instant.practice(state.start,lobby.mode)
    stepping = false
    pause()
  }
}
function present(events: Event[], fresh = false) {
  if (events.length || fresh) lobby.stage.react(world, events)
  for (const e of events) {
    if (e.type === 'death' && e.id === 'A') lobby.hit()
    if (e.type === 'shore') bounces[e.id] = { tick: world.tick, path: e.path }
    if (e.type === 'death' && e.fallKind) falls[e.id] = e.fallKind
    if (e.type === 'recallRejected' && e.id === 'A') rejected(e.reason)
    if (e.type === 'interrupt' && e.id === 'A') flash('召回中斷 · ' + (e.reason ? stopText[e.reason] : '中止'))
    if (e.type === 'recalled' && e.id === 'A') flash('已召回', 'good')
    if (e.type === 'impact' && e.id === 'A') {
      note=e.phase==='out' ? '去程命中 · 轉入回程' : '回程命中 · 後段無傷'
      until=world.tick+36
    }
    if (e.type==='parry' && rules(world.series).spend) {
      note=(e.id==='A'?'你':'對手')+'擋下來鏢 · 這刀只能防守'
      until=world.tick+48
    } else if (e.type === 'parry' || e.type === 'wall' || e.type === 'interrupt' || e.type === 'push') {
      note = (e.id === 'A' ? '你' : '對手') + { parry: '擋下來鏢', wall: terrain ? '的鏢撞牆落地' : '的鏢撞柱落地', interrupt: '的召回中斷', push: '踢中對方' }[e.type]
      until = world.tick + 48
    }
    if (e.type === 'land' && e.how === 'fix' && e.id === 'A') {
      note = '已修正落點'; until = world.tick + 48
    }
  }
  world.players.forEach((p, i) => {
    const bounce = bounces[p.id]
    if (bounce && (p.blade.phase !== 'down' || world.tick - bounce.tick >= 12)) delete bounces[p.id]
    if (!trails || net.active) return
    for (const j of [0, 1]) {
      const line = traces[i * 2 + j]!
      if (j && (p.blade.phase === 'held' || activePlane() && p.blade.phase==='down')) line.length = 0
      else line.push(j ? p.blade.pos : p.pos)
      if (line.length > 60) line.shift()
    }
  })
}
// 停留最後一刻的掃掠仍無傷害，刻末快照此時已是回程 age 0。
function turningBack(p:Fighter) {
  const b=p.blade
  return b.turnAt!==undefined && (b.phase==='hover' || (b.phase==='back' && b.age===0))
}
function status(p: Fighter, current: typeof world, trace?: Passage[]) {
  const {result}=current
  if (p.dead || result?.deaths.some(d => d.id === p.id)) return '已淘汰'
  if (!classic && result) return result.winner === p.id ? '勝出' : '平手'
  if (p.dash && (classic || !p.stance)) return '衝刺中'
  if (p.stance?.spent) return '已擋鏢'
  if (p.stance) return { throw: '蓄力中', recall: '召回中', slash: '格擋中', kick: '踢擊中' }[p.stance.kind]
  const phase = p.blade.phase
  const leg = phase==='held' || phase==='down' ? phase : trace?.find(x=>x.owner===p.id)?.phase ?? phase
  if (canTurn(p,current.series) && (current!==world || !state.pending[p.id])) return '可折返'
  if (turningBack(p)) return '折返中'
  if (p.blade.harmless) return '無傷回程'
  return { held: '持鏢', out: '去程', hover: '停留', back: '回程', down: '鏢落地' }[leg]
}
function label(id: Seat) {
  if (id === 'A') return '你'
  const actor = cast[id]
  // 四席可重複選角，名字相同時使用房間原席，換視角後也能指認。
  const same = world.players.length === 4 && world.players.some(p => p.id !== id && cast[p.id] === actor)
  return (same ? net.identity(id) + ' ' : '') + actors[actor].name
}
function button(id: Slot, p: Fighter) {
  const b = el<HTMLButtonElement>(id), kind = skill(id, p.blade.phase)
  const wait = id === 'dash' ? p.cooldown : id === 'melee' ? p.recovery :
    p.stance?.kind === 'recall' ? p.stance.left : 0
  const total = id === 'dash' ? c.cooldown : id === 'melee' ? c.recovery : c.recall
  const channel = id === 'throw' && p.stance?.kind === 'recall'
  const turning=id==='throw' && !state.pending[p.id] && canTurn(p,world.series)
  const ready = kind === 'dash' && canStart(p, 'dash')
  if (id === 'throw') {
    const tone = turning ? 'turn' : channel ? 'channel' : !kind ? 'flying' : feedback?.tone ?? p.blade.phase
    if (b.dataset.state !== tone) b.dataset.state = tone
  }
  b.classList.toggle('ready', ready)
  const title = turning ? '折返' : id==='throw' && turningBack(p) ? '折返中' :
    channel ? '取消召回' : kind ? { throw: '投擲', recall: '召回', kick: '踢擊', slash: '揮砍', dash: '衝刺' }[kind] : '飛行中'
  const label = b.querySelector('span')!, timer = b.querySelector('small')!
  const countdown = wait > 1 ? (Math.ceil(wait * 10 / gameInfo.hz) / 10).toFixed(1) : ''
  const accessible = ready ? '衝刺就緒' : title + (countdown && !channel ? '，' + countdown + ' 秒' : '')
  if (b.getAttribute('aria-label') !== accessible) b.setAttribute('aria-label', accessible)
  if (label.textContent !== title) label.textContent = title
  if (timer.textContent !== countdown) timer.textContent = countdown
  b.classList.toggle('alternate', kind === 'recall' || kind === 'kick')
  b.classList.toggle('cooling', wait > 1)
  // 一般招式允許緩衝，飛行中的折返必須當刻可用。
  b.classList.toggle('unavailable', !turning && !channel && (!kind || !canStart(p, kind)))
  b.disabled = !turning && !kind
  b.style.setProperty('--fill', !kind ? '0%' : wait > 1 ? (1 - wait / total) * 100 + '%' : '100%')
}
onTap(el('notice'), () => {
  const live = world.players.filter(p => !p.dead)
  const i = live.findIndex(p => p.id === following)
  following = live[(i + 1) % live.length]?.id
})
function hud(a: Fighter, b: Fighter, current: typeof world, trace?: Passage[], mode?:Plane, demo?:'kick'|'skip') {
  const duel = !classic && !net.active && current.players.length===2
  const field = terrainDemo ?? terrain
  el('duelStrip').hidden = el('duelMark').hidden = !duel && !field
  const master=duel && !terrainDemo && mode && current.series==='S2' ? terrain?.level==='master' ? 'M0' : lab.master : undefined
  const badge=el('masterMark')
  badge.hidden=!master && !demo && !(terrainDemo && duel)
  badge.toggleAttribute('data-muted',!demo && master==='M1')
  // 回看倒帶時只計到游標當刻，合成戰例不沿用當局模式或計數。
  const count=current===world ? removed.length : removed.filter(t=>t<=current.tick).length
  show('masterMark',terrainDemo && duel ? terrainDemo.label : demo ? 'M0 '+(demo==='kick'?'有踢':'不踢') :
    master==='M1' ? 'M1 禁刀 ×'+count : master ? 'M0 原版':'')
  const group=!!field && current.players.length===4
  const hitMark=el('hitMark')
  hitMark.hidden=!group
  hitMark.toggleAttribute('data-return',group && current.hitRule==='return')
  show('hitMark',group ? terrainDemo ? 'B・'+terrainDemo.label : current.hitRule==='return' ? 'B 返程' : '原版落鏢' : '')
  if (field) {
    const tag = mode ? 'S2 · '+planeCaption(mode,!!lobby.stage.generation,true) : '混戰 · A 0.49 m'
    show('duelMark',terrainTitle(getTerrain(field.id))+' · '+tag+' · #'+(terrainDemo?.seed ?? state.seed))
  } else if (duel) {
    const series=mode && lab.series
    const depth=!!lobby.stage.generation
    show('duelMark',series ? series+' · '+planeCaption(mode!,depth,true)+' · #'+(demo ? 4001:state.seed) :
      mode ? planeCaption(mode,depth) : duelCaption(current))
  }
  const noRival = current.players.length === 4 && b.id === 'A'
  show('aState', status(a, current,trace))
  show('bState', noRival ? '已淘汰' : status(b, current,trace))
  el('aCd').style.width = (1 - a.cooldown / c.cooldown) * 100 + '%'
  el('bCd').style.width = noRival ? '0%' : (1 - b.cooldown / c.cooldown) * 100 + '%'
  show('time', String(Math.ceil((limit - current.tick) / gameInfo.hz)).padStart(2, '0'))
}
function paintReview(at: number) {
  const { view, bounces, marks, now, example, reading, trace, samePlane, demo } = instant.frame(at)
  display.selectMap(view.mapId)
  if (!drawFrame('review',view,display.camera,lobby.stage.generation,at)) return
  const a = view.players[0], b = target(view)
  const who = example ? (id: Seat) => id + ' ' + actors[cast[id]].name : label
  lobby.update(view, cast, b, false, false, false, who, example)
  const mode=terrainDemo ? view.players.length===2 ? 'P2' : undefined : samePlane ? activePlane() : undefined
  hud(a, b, view,trace,mode,demo)
  show('stage', example ? '戰例' : '回看')
  const options = {
    online: false, hitbox: hitbox && !reading, trails: false, direction: a.face, dash: a.face, canceled: true,
    localTick: view.tick, predicted: false, bounces, example, marks, trace, reading, height:mode && heightOf(mode),
    edge: view.players.length===2 ? view.trial?.radius ?? radii.A : undefined,
    labels: { A: who('A'), B: who('B'), C: who('C'), D: who('D') },
  }
  const depth = lobby.stage.draw({ camera: display.camera, size: display.size, view, options, cast, now, effects: lobby.effects })
  display.draw(view, { ...options, depth }, [])
}
function paint(now: number) {
  if (instant.active) return paintReview(now)
  display.selectMap(world.mapId)
  const preview = !classic && !terrain && !net.active && !world.tick && !playing && panel.hidden
  const running = net.active ? net.playing : playing
  const cadence = classic || running ? 'live' : preview ? 'preview' : 'idle'
  if (!drawFrame(cadence,world,display.camera,lobby.stage.generation,now)) return
  const { view, localTick, predicted } = net.draw(world)
  const sample = view
  const a = player(sample, 'A'), result = world.result
  const watching = a.dead && !result
  const b = (watching && sample.players.find(p => p.id === following && !p.dead)) || target(sample,world)
  if (watching) following = b.id
  const next = warning(world.tick,world.mapId)
  if (feedback && feedback.until <= world.tick) feedback = undefined
  input.refreshCancel()
  const ready = !world.tick && !running && !terrain
  const picking = ready && !net.active && !!panel.hidden
  lobby.update(world, cast, b, ready, net.active, !panel.hidden, label)
  lobby.showChoices(picking)
  if (!panel.hidden) lab.reflect(!!lobby.stage.generation)
  if (picking && !classic && view.players.length===2) {
    const caption=lab.caption(view,!!lobby.stage.generation)
    if (caption) show('route',caption)
  }
  document.body.classList.toggle('fighting', running)
  const bannerText = watching && running ? '已淘汰 · 跟看 ' + label(b.id) + '　換人 ›' : ''
  el('notice').hidden = !bannerText
  if (bannerText) show('notice', bannerText)
  const plane=activePlane()
  hud(a, b, world,lastPassages,plane)
  instant.offer(!classic && !net.active && !!result && !!panel.hidden)
  show('stage', result ? '終局' : stepping ? world.tick + ' 刻' : next ? '即將塌陷' : ready ? '準備' :
    !running ? '暫停' : slow && !net.active ? '慢放' : touch ? '秒' : '剩餘秒數')
  if (touch && !a.dead) for (const id of ['throw', 'melee', 'dash'] as const) button(id, world.players[0])
  show('pause', touch ? '' : playing ? 'Ⅱ' : '▷')
  go.hidden = playing || !panel.hidden || net.active
  el('back').hidden = classic || go.hidden || ready || stepping
  show('back',terrain ? '換圖・退出' : '選角換圖')
  el('online').hidden = go.hidden || (!classic && !ready) || !document.body.hasAttribute('data-online')
  el('advance').hidden = !stepping || !!result || !panel.hidden
  show('go', result ? terrain ? terrain.roll ? '換種子再戰' : '同種子再戰' : '立即再戰' :
    ready ? state.start === 'duel' ? '開始對戰' : '開始練習' : '繼續')
  banner.hidden = net.active || !result && (playing || ready || !panel.hidden || stepping)
  if (!banner.hidden) {
    const champion = !classic && result?.winner ? player(sample,result.winner).pos : undefined
    // 時間到時倖存者都在最後一小塊地面，勿把平手卡蓋在中央。
    const top = champion ? (portrait ? -champion.x : champion.y) < 0.6 ? '77%' : '23%' :
      !classic && result?.reason === 'time' ? '79%' : ''
    if (banner.style.top !== top) banner.style.top = top
    const { title, detail, tip } = verdict(result, world.players.length === 4, classic, falls, label)
    show('verdict', title)
    show('outcome', detail)
    show('counter', instant.advice ?? tip)
  }
  show('resume', go.textContent!)
  show('lesson', lesson())
  if (!touch) {
    const k = input.bindings
    const hint = [k.up, k.left, k.down, k.right].map(keyName).join('') + ' 移動　' +
      keyName(k.throw) + (rules(world.series).manual?' 投擲／折返／召回　':' 投擲／召回　') + keyName(k.melee) + ' 近戰　' + keyName(k.dash) + ' 衝刺　' +
      keyName(k.direct) + ' 指定方向　' + keyName(k.cancel) + ' 取消'
    show('hint', hint)
  }
  const guides = input.guides(sample,localTick,touch,predicted)
  const { active, aiming, direction, launch } = guides
  const shot = launch && shotPreview(launch.pos, a.stance?.kind === 'throw' ? a.stance.dir : direction, sample.mapId)
  const localDuel = !classic && !net.active && sample.players.length===2
  const far = launch && (localDuel ? beyondReach(dist(launch.pos,b.pos),c.range,sample) :
    dist(launch.pos,b.pos) > c.range + c.radius + c.blade)
  const risk = launch?.fall ? '出手前會墜落' :
    [shot?.blocked ? (terrain?'投擲線上有牆':plane?'投擲線上有柱':'首撞柱') : '', far ? '敵超射程' : ''].filter(Boolean).join(' · ')
  const alert = feedback?.tone ?? ''
  if (el('tip').dataset.alert !== alert) el('tip').dataset.alert = alert
  const different = guides.command && dist(active === 'dash' ? guides.dash : direction, guides.command) > 0.1
  const cue = different ? '方向有偏差，依白短線' : guides.command ? '白短線為送招方向' : ''
  const suffix = cue ? ' · ' + cue : ''
  show('tip', touch && !running ? '' : watching ? world.players.filter(p => !p.dead).length + ' 人存活' :
    input.canceled() ? '放開取消' : input.arming() ? '停留後放開取消' :
    net.holding ? '等待更新 · 操作仍會送出' :
    result ? net.active || world.players.length > 2 ? '本局結束' :
      state.trial || lab.fixed ? '試驗局 · 回看可量判定' : '到設定查看本頁統計' : stepping ? '第 ' + world.tick + ' 刻' :
    a.stance?.kind === 'recall' ? '召回中 · 回中再推可退出' :
    !state.pending[a.id] && canTurn(a,world.series) ? '可折返 · 再按投擲' :
    turningBack(a) ? '折返中 · 停留無傷' :
    feedback ? feedback.message : next ? '紅區即將塌陷，快往內移動' :
    active === 'dash' ? '○ 安全　◇ 修正　× 墜落' + suffix :
    risk && (aiming || (!touch && !active)) ? risk + suffix :
    touch && active ? '放開施放 · 紅圈停留取消' + suffix :
    until > world.tick ? note : a.blade.phase === 'down' ? '沿箭頭拾鏢或按下召回' :
    cue || (touch && performance.now() > tipUntil ? '' : lesson()))
  const options = { ...guides, bounces, previewOnly: !classic && picking,
    command:localDuel && plane && launch && !active && !touch && !a.stance && !a.dash ? direction : guides.command,
    height:localDuel && plane ? heightOf(plane) : undefined,
    edge:localDuel ? view.trial?.radius ?? radii.A : undefined,
    trace:localDuel ? lastPassages : undefined,
    target: view.players.length === 4 && !result && running ? b.id : undefined,
    labels: !classic || view.players.length === 4 ? {
      A: '你', B: label('B'), C: label('C'), D: label('D'),
    } : undefined,
    canceled: input.canceled(), online: net.active, hitbox: hitbox && !net.active, trails: trails && !net.active }
  const depth = lobby.stage.draw({ camera: display.camera, size: display.size, view, options, cast, now, effects: lobby.effects })
  display.draw(view, { ...options, depth }, traces)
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
  net.frame(now)
  paint(now)
  requestAnimationFrame(animate)
}

const exampleSelect = el<HTMLSelectElement>('example')
el('edgeCase').onclick = () => {
  if (terrain || classic || net.active || lobby.royale() || world.tick || playing || panel.hidden || instant.active) return
  cancelCase()
  const clip=Recap.example(edgeExample(world.trial?.radius ?? radii.A).moments)
  panel.hidden = true
  instant.open(clip,true)
}
const screenCase = el<HTMLButtonElement>('screenCase')
function describeCase() {
  const local = exampleSelect.value === '2' || exampleSelect.value === '4'
  show('caseNote', getMap(local ? lobby.map() : 'island-3').name + ' · A 席使用' + actors[lobby.actor()].name + ' · 可逐刻回看')
}
let request: AbortController | undefined
function cancelCase() {
  el('demoError').hidden=true
  if (!request) return
  request.abort()
  request = undefined
  screenCase.disabled = false
  describeCase()
}
for (const demo of ['kick','skip'] as const) el(demo+'Demo').onclick=async()=>{
  const before=state
  const allowed=()=>!!lab.master && state===before && !net.active && !playing && !world.tick &&
    !panel.hidden && !instant.active
  if (!allowed()) return
  cancelCase()
  const current=new AbortController()
  request=current
  try {
    const { masterExample }=await import('./examples.ts')
    if (request!==current || !allowed()) return
    const clip=await masterExample(demo,current.signal)
    if (request!==current || !allowed()) return
    panel.hidden=true
    instant.open(clip,true,demo)
  } catch {
    if (request===current && allowed()) el('demoError').hidden=false
  } finally {
    if (request===current) request=undefined
  }
}
exampleSelect.onchange = () => { cancelCase(); describeCase() }
screenCase.onclick = async () => {
  const before = state, group = exampleSelect.value
  const allowed = () => !terrain && !classic && !net.active && state === before && !playing && !world.tick &&
    !panel.hidden && !instant.active && exampleSelect.value === group
  if (!allowed() || screenCase.disabled) return
  const current = new AbortController()
  request = current
  screenCase.disabled = true
  show('caseNote', '載入合成戰例…')
  try {
    const { example } = await import('./examples.ts')
    if (request !== current || !allowed()) return
    const clip = await example(lobby.map(), group, current.signal)
    if (request !== current || !allowed()) return
    panel.hidden = true
    instant.open(clip)
  } catch {
    if (request === current && allowed()) show('caseNote', '戰例未能載入，請再試一次。一般對戰仍可使用。')
  } finally {
    if (request === current) {
      request = undefined
      screenCase.disabled = false
    }
  }
}
function menu() {
  cancelCase()
  pause()
  el<HTMLButtonElement>('step').disabled = !!world.result
  panel.hidden = false
  el('phoneSetup').hidden = el('opponentChoice').hidden = !!terrain
  el('terrainPanel').hidden = !terrain
  if (terrain) {
    const map = getTerrain(terrain.id)
    const rule=terrain.hitRule
    show('terrainCurrent',map.name+' · '+terrain.seats+' 人 · '+levels[terrain.level]+' · #'+terrain.seed+
      (rule ? ' · '+hitLabels[rule] : ''))
    show('terrainHelp',map.hint+' '+(rule ? hitTips[rule]+'混戰不能主動折返。' : '原速投擲離手 0.2 秒後，可再按折返。'))
  }
  el('duelLab').hidden = !!terrain || classic || net.active || !!world.tick || lobby.royale()
  el('wideChoice').hidden = !!terrain || net.active || !!world.tick || !lobby.eligible()
  el('examples').hidden = !!terrain || classic || net.active || !!world.tick
  if (!el('examples').hidden) describeCase()
  prefs.refresh()
  if (terrain) show('preferenceNote','戰術新圖固定急停、標準搖桿、近戰按下朝敵、衝刺拖放。不計入本頁統計。')
  panel.scrollTop = 0
}
function leaveTerrain() {
  if (terrain && !net.active && !playing && !instant.active) reset(false)
}
const chooseTerrain = terrainMenu(choice=>reset(true,choice),leaveTerrain,sample=>{
  terrainDemo=sample
  document.body.classList.add('terrain')
  instant.open(sample.clip,{ at:sample.at, done() {
    terrainDemo=undefined
    document.body.classList.remove('terrain')
    sample.done()
  } })
})
function openTerrain() {
  if (classic || net.active || playing || instant.active || !terrain && world.tick) return
  cancelCase()
  input.clear()
  chooseTerrain(terrain,lobby.royale(),lobby.difficulty())
}
el('terrainEntry').onclick = el('terrainChange').onclick = openTerrain
el('terrainLeave').onclick = leaveTerrain
go.onclick = el('resume').onclick = toggle
onTap(el('pause'), () => touch ? menu() : toggle())
onTap(el('back'), () => terrain ? openTerrain() : reset(false))
el('reset').onclick = () => reset(false)
start.onchange = () => {
  lobby.practice(start.value as Start | 'royale')
  start.blur()
  reset(false)
}
mode.onchange = () => { lobby.remember(); mode.blur(); reset(false) }
el('menu').onclick = menu
el('close').onclick = () => { cancelCase(); input.clear(); panel.hidden = true }
el('step').onclick = el('advance').onclick = () => {
  if (state.result || net.active || instant.active) return
  cancelCase()
  pause()
  stepping = true
  tick()
  panel.hidden = true
}
function flag(id: string, change: (value: boolean) => void) {
  const button = el(id)
  button.onclick = () => {
    const value = button.getAttribute('aria-pressed') !== 'true'
    button.setAttribute('aria-pressed', String(value))
    change(value)
  }
}
flag('slow', setSpeed)
flag('pace', setSpeed)
flag('trails', v => {
  trails = v
  if (!v) traces = Array.from({ length: 8 }, () => [])
})
flag('hitbox', v => { hitbox = v })
window.addEventListener('blur', pause)
window.addEventListener('pagehide', pause)
document.addEventListener('visibilitychange', () => { if (document.hidden) pause() })
function resize() {
  const wasPortrait = portrait, wasTouch = touch
  layout()
  if (net.active) input.resize()
  else if (wasPortrait !== portrait || wasTouch !== touch) pause()
  else input.clear()
  display.resize()
}
window.addEventListener('resize', resize)
watchResolution(display.resize)
compact.addEventListener('change', resize)
window.screen.orientation?.addEventListener('change', pause)
window.addEventListener('orientationchange', pause)
reset(false)
requestAnimationFrame(animate)
