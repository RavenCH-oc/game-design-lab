import { getMap, isMapId, mapIds, type MapId, type Mode, type Start, type Fighter, type Snapshot, type Seat } from '../index.ts'
import { colors, isActor, levels, lineup, type ActorId, type Cast, type Level } from '../roster.ts'
import { el } from './input.ts'
import { depth } from './depth.ts'
import { route } from './practice.ts'
import { initialOpponents, launchQuery, readLaunch, trialLevel, type Game } from './launch.ts'

const routes: Record<MapId,string> = {
  'island-3': '原版雙坑', 'harbor-1': '無坑 · 雙柱', 'grove-1': '無坑 · 錯位柱',
  'kiln-1': '雙小坑 · 雙柱', 'aurora-1': '無坑 · 四柱',
}
const maps = [...mapIds.slice(1), mapIds[0]]
const select = (id: string) => el<HTMLSelectElement>(id)
const option = (key: string, value: string) => new Option(value, key)
const params = new URLSearchParams(location.search)
export const classic = params.get('classic') === '1'
const setup = readLaunch(params)
export const actorImages = Object.fromEntries([...document.querySelectorAll<HTMLButtonElement>('#picks button')]
  .map(b => [b.dataset.actor!, b.querySelector('img')!.src])) as Record<ActorId, string>

export function deck(touch: boolean, reset: () => void) {
  document.body.classList.add(classic ? 'classic' : 'voyage')
  const island = select('island'), gameType = select('gameType'), level = select('difficulty')
  const mode = select('mode'), start = select('start')
  const detail = select('detail')
  const wide = el<HTMLInputElement>('wide')
  wide.checked = !classic && !!setup.wide
  const fx = el<HTMLInputElement>('effects'), vibration = el<HTMLInputElement>('vibration')
  let actor: ActorId = setup.actor
  let mapId: MapId = setup.map ?? 'harbor-1'
  const picked = () => [...document.querySelectorAll<HTMLButtonElement>('#picks button')]
  const gallery = el<HTMLAnchorElement>('guide')
  const practice = () => start.value !== 'duel' && start.value !== 'royale'
  const royale = () => !classic && gameType.value === 'royale'
  const map = () => classic || practice() ? 'island-3' : mapId
  const eligible = () => classic ? undefined : trialLevel(gameType.value as Game,mode.value as Mode,map())
  const trial = () => wide.checked ? eligible() : undefined
  const difficulty = () => Object.hasOwn(levels, mode.value) ? mode.value as Level : 'normal'
  // 雙人和混戰各自記住局前選擇，練習的固定投擲不會帶回下一場。
  const opponents: Record<string, string> = { ...initialOpponents }
  function remember() {
    if (!classic) opponents[gameType.value] = mode.value
  }
  function practiceMode(selected: string) {
    gameType.value = selected
    start.value = selected
    mode.value = classic ? selected === 'duel' ? 'sparring' : selected === 'block' ? 'fixed' : 'still'
      : opponents[selected] ?? 'normal'
  }
  if (!classic) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) fx.checked = false
    detail.value = setup.flat ? '2d' : touch ? 'low' : 'high'
    el('phoneSetup').prepend(el('setup'))
    el('deck').append(el('actions'))
    start.add(option('royale', '四人混戰'), 1)
    if (setup.level) opponents[setup.game] = setup.level
    practiceMode(setup.game)
    for (const o of mode.options) level.add(option(o.value, o.text))
    for (const id of maps) island.add(option(id, getMap(id).name))
    for (const button of picked()) button.onclick = () => {
      const id = button.dataset.actor
      if (isActor(id)) { actor = id; sync(); reset() }
    }
    wide.onchange = () => { wide.blur(); reset() }
    el('previous').onclick = () => cycle(-1)
    el('next').onclick = () => cycle(1)
    island.onchange = () => {
      if (isMapId(island.value)) mapId = island.value
      island.blur()
      reset()
    }
    level.onchange = () => {
      mode.value = level.value
      remember()
      level.blur()
      reset()
    }
    gameType.onchange = () => {
      practiceMode(gameType.value)
      gameType.blur()
      reset()
    }
  } else {
    mode.value = 'sparring'
    detail.value = '2d'
  }
  function cycle(by: number) {
    mapId = maps[(maps.indexOf(mapId) + by + maps.length) % maps.length]!
    reset()
  }
  function sync() {
    if (classic) return
    if (!eligible()) wide.checked = false
    const lab = trial()
    for (const b of picked()) b.setAttribute('aria-pressed', String(b.dataset.actor === actor))
    gallery.href = './gallery.html?' + launchQuery({
      actor, map: mapId, game: gameType.value as Game, level: mode.value as Mode, flat: detail.value === '2d',
      wide: lab ? true : undefined,
    })
    level.value = mode.value
    island.value = map()
    el('mapName').textContent = getMap(map()).name
    el('route').textContent = practice() ? route(start.value as Start,mode.value as Mode) : lab === 'normal' ? '繞側開場 · 試驗' :
      lab ? '坑角尋路 · 試驗' : routes[map()]
    el('wideHint').textContent = [
      mode.value === 'normal' ? '普通開場先橫移' : '',
      getMap(map()).holes.length ? '沿坑邊繞路' : '',
    ].filter(Boolean).join('，') + '。僅單機生效。'
    const drill = practice()
    for (const id of ['next','previous','island']) el<HTMLButtonElement>(id).disabled = drill
    el('next').hidden = el('previous').hidden = drill
    el('pace').hidden = !drill
    el('harbor').setAttribute('aria-label',drill ? '練習提示與速度' : '選擇地圖')
  }
  sync()
  const stage = depth(el('arena'), detail, el('renderNote'), sync)
  detail.addEventListener('change', sync)
  const bodies = document.body.classList
  const aFace = el<HTMLImageElement>('aFace'), bFace = el<HTMLImageElement>('bFace')
  const teammates = el('survivors')
  let last = ''
  function update(world: Snapshot, cast: Cast, other: Fighter, ready: boolean, linked: boolean, panel: boolean,
    label: (id: Seat) => string, example = false) {
    const a = world.players[0], multi = world.players.length === 4
    const current = world.mapId ?? 'island-3'
    if (document.body.dataset.map !== current) document.body.dataset.map = current
    // 房主離開後可直接在原對話開另一房，不一定經過離開連線的流程。
    if (classic && !multi) {
      const row = 'classic/' + current + '/' + linked
      if (last !== row) {
        bodies.remove('squad', 'spectating')
        teammates.hidden = true
        teammates.replaceChildren()
        bFace.hidden = false
        el('hud').style.removeProperty('--foe')
        el('hud').querySelector('.red b')!.textContent = linked ? '對手' : '陪練'
        el('board').setAttribute('aria-label',getMap(current).name + '，青色是你，紅色是對手')
        last = row
      }
      return
    }
    bodies.toggle('picking', ready && !linked && !panel)
    bodies.toggle('spectating', !!a.dead && !world.result)
    bodies.toggle('squad', multi)
    if (aFace.src !== actorImages[cast.A]) aFace.src = actorImages[cast.A]
    if (bFace.src !== actorImages[cast[other.id]]) bFace.src = actorImages[cast[other.id]]
    teammates.hidden = !multi || ready && !linked
    const row = current + world.players.map(p => p.id + cast[p.id] + label(p.id) + (p.dead ?? '')).join('/') + other.id + linked + example
    if (last !== row) {
      last = row
      if (!classic) el('hud').querySelector('.cyan b')!.textContent = example ? label('A') : '你'
      // 全滅或本人獨勝時，公開終局無法回推最後淘汰者。右側顯示其餘席位的共同結果。
      const noRival = multi && other.id === 'A'
      bFace.hidden = noRival
      el('hud').querySelector('.red b')!.textContent = noRival ? '其餘三席' :
        multi || example ? label(other.id) : linked ? '對手' : 'AI'
      el('board').setAttribute('aria-label', getMap(current).name + (example ? '，合成戰例，青色是 A 席' :
        multi ? '，青色是你，金色準星是點投目標' : '，青色是你，紅色是對手'))
      el('hud').style.setProperty('--foe', noRival ? '#c4dbea' : colors[other.id])
      teammates.replaceChildren(...world.players.map(p => {
        const item = document.createElement('span')
        item.style.setProperty('--tone', colors[p.id])
        if (p.dead) item.className = 'out'
        item.textContent = label(p.id)
        return item
      }))
    }
  }
  return {
    stage, sync, map, eligible, trial, actor: () => actor, difficulty, royale, update,
    get cast() { return lineup(actor) },
    get mode() { return mode.value as Mode },
    get effects() { return fx.checked },
    hit() { if (!classic && vibration.checked && document.hasFocus()) navigator.vibrate?.(45) },
    practice(start: Start | 'royale') { practiceMode(start) },
    remember,
    showChoices(show: boolean) {
      if (classic) return
      const parent = show ? el('deck') : document.querySelector('footer')!
      if (el('actions').parentElement !== parent) parent.append(el('actions'))
    },
  }
}
