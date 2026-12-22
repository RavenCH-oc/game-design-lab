// 僅供本機 --check。以頁面上的元素、畫面像素及合成輸入驗證，不接觸遊戲內部狀態。
import { settings as c, type Vec } from '../index.ts'
import { dist } from '../core/geometry.ts'
import { fit, screenPoint, type Camera } from '../ui/projection.ts'
import { storageKey } from '../ui/bindings.ts'

const frame = document.querySelector('iframe')!
const log = document.querySelector('pre')!
const doc = () => frame.contentDocument!
const win = () => frame.contentWindow!
const get = (id: string) => doc().getElementById(id)!
const text = (id: string) => get(id).textContent?.trim() ?? ''
const rect = (id: string) => get(id).getBoundingClientRect()
const canvas = () => doc().querySelector('canvas')!
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
function check(ok: boolean, name: string) {
  if (!ok) throw Error(name)
  log.textContent += '\n通過　' + name
}
async function waitFor(name: string, condition: () => boolean) {
  const start = performance.now()
  while (!condition()) {
    if (performance.now() - start > 5000) throw Error('等候逾時，' + name + ' ' +
      ['stage', 'aState', 'banner'].map(id => get(id)?.innerText ?? '').join(' '))
    await delay(25)
  }
}
async function painted() {
  // 至少跨過一次 ResizeObserver 通知及其後的完整繪製。
  for (let i = 0; i < 3; ++i) await new Promise(resolve => win().requestAnimationFrame(resolve))
}
function choose(value: string, id = 'start') {
  const s = get(id) as HTMLSelectElement
  s.value = value
  s.dispatchEvent(new Event('change'))
}
async function begin(start: string, still = false) {
  choose(start)
  if (still) choose('still', 'mode')
  get('go').click()
  await waitFor('開局', () => get('go').hidden && text('aState') === '持鏢')
  await painted()
}
function center(id: string, dx = 0, dy = 0) {
  const r = rect(id)
  return { x: r.left + r.width / 2 + dx, y: r.top + r.height / 2 + dy }
}
function touch(id: string, type: string, pointerId: number, p = center(id)) {
  get(id).dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, pointerId, pointerType: 'touch', clientX: p.x, clientY: p.y,
  }))
}
function key(code: string, down = true) {
  win().dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, cancelable: true }))
}
function mouse(type: string, p: Vec) {
  canvas().dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'mouse', button: 0,
    pointerId: 1, clientX: p.x, clientY: p.y }))
}
function covers(a: DOMRect, b: DOMRect) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}
function target(id: string) {
  const r = rect(id), p = center(id)
  return r.width >= 44 && r.height >= 44 && r.left >= 0 && r.top >= 0 &&
    r.right <= win().innerWidth && r.bottom <= win().innerHeight &&
    get(id).contains(doc().elementFromPoint(p.x, p.y))
}
function pixels() {
  const board = canvas(), r = board.getBoundingClientRect()
  const { data, width, height } = board.getContext('2d')!.getImageData(0, 0, board.width, board.height)
  return (p: Vec) => {
    const x = Math.floor((p.x - r.x) * width / r.width), y = Math.floor((p.y - r.y) * height / r.height)
    const i = (x + y * width) * 4
    return { r: data[i]!, g: data[i + 1]!, b: data[i + 2]! }
  }
}
async function layout(w: number, h: number) {
  get('reset').click()
  choose('duel')
  frame.width = String(w)
  frame.height = String(h)
  await waitFor('視窗套用', () => win().innerWidth === w && win().innerHeight === h)
  await painted()
  const name = w + ' × ' + h, mobile = w <= 900, portrait = h > w
  const board = canvas().getBoundingClientRect(), field = rect('field')
  check(doc().body.classList.contains('touch') === mobile && doc().body.classList.contains('portrait') === portrait &&
    (!mobile || (board.width === w && board.height === h && board.x === 0 && board.y === 0)), name + ' 畫布與方向')
  const camera = fit(field, mobile, portrait)
  const screen = (x: number, y: number) => screenPoint(camera, { x, y })
  const a = screen(-9, -6), b = screen(9, 6)
  const floor = new DOMRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(a.x - b.x), Math.abs(a.y - b.y))
  const head = screen(0.46, 0.46), hw = Math.abs(head.x - camera.origin.x) * 2, hh = Math.abs(head.y - camera.origin.y) * 2
  const read = pixels()
  const corners = [-1, 1].every(i => [-1, 1].every(j => read(screen(8.5 * i, 5.5 * j)).g > 130))
  function face(x: number) {
    const p = screen(x, 0)
    return read({ x: p.x + (portrait ? hw * 0.3 : 0), y: p.y - 0.23 * camera.tilt * camera.zoom + (portrait ? 0 : hh * 0.3) })
  }
  const you = face(-c.starts.duel.x), foe = face(c.starts.duel.x)
  check(corners && you.g > 210 && you.r < 110 && foe.r > 215 && foe.g < 155, name + ' 四角地表和雙方角色像素')
  const ids = mobile ? ['moveZone', 'dash', 'melee', 'throw', 'go', 'pause'] : ['pause', 'reset', 'start', 'go', 'menu']
  const covered = [...ids, 'hud', ...(mobile ? ['stick', 'skills'] : [])].filter(id => covers(floor, rect(id)))
  const bad = ids.filter(id => !target(id))
  check(!bad.length && !covered.length && floor.left > 0 && floor.right < w && floor.top > 0 && floor.bottom < h,
    name + ' 可點範圍、44 px 和地表無遮擋' + (bad.length || covered.length ? ' ' + [...bad, ...covered].join(' ') : ''))
  if (mobile) check(['dash', 'melee', 'throw'].every(id =>
    win().getComputedStyle(get(id), '::before').backgroundImage.includes('conic-gradient')), name + ' 三鍵冷卻環可見')
  const fmt = (...ns: number[]) => ns.map(n => n.toFixed(2)).join(' × ')
  log.textContent += '\n　地表左上 (' + fmt(floor.x, floor.y) + ')，寬高 ' + fmt(floor.width, floor.height) +
    '，角色主體 ' + fmt(hw, hh) + (mobile ? '，主鍵／近戰／衝刺／移動盤 ' + fmt(...['throw', 'melee', 'dash', 'stick'].map(id => rect(id).width)) : '')
  return { camera, floor }
}

const aiming = () => get('skills').classList.contains('aiming')
const moving = () => get('stick').classList.contains('pressed')
const canceling = () => get('skills').classList.contains('canceling')
async function portraitTests(floor: DOMRect) {
  get('pause').click()
  check(!get('panel').hidden && ['start', 'reset', 'close', 'resume'].every(target) &&
    text('lesson').includes('左手'), '從暫停選單切起點、重看提示')
  await begin('throw')
  const origin = center('moveZone', 16, -8)
  touch('moveZone', 'pointerdown', 1, origin)
  check(dist(center('stick'), origin) < 1, '左指觸點為搖桿中立點')
  touch('moveZone', 'pointermove', 1, { x: origin.x, y: origin.y - 26 })
  touch('throw', 'pointerdown', 2)
  const zone = rect('cancelZone')
  check(aiming() && moving() && zone.width >= 44 && zone.height >= 44 && !covers(zone, floor) &&
    !covers(rect('wheel'), floor) && !covers(get('tip').parentElement!.getBoundingClientRect(), floor) &&
    ['melee', 'throw', 'dash'].every(id => !covers(zone, rect(id))), '雙指操作盤和獨立取消區未遮擋地表')
  touch('throw', 'pointermove', 2, center('cancelZone'))
  await painted()
  check(canceling() && text('tip') === '放開取消', '進入取消區與放手提示')
  touch('throw', 'pointermove', 2, center('throw', 0, -140))
  check(!canceling() && aiming(), '離開取消區恢復瞄準')
  touch('throw', 'pointerup', 2, center('cancelZone'))
  touch('throw', 'lostpointercapture', 2)
  await delay(180)
  check(text('aState') === '持鏢' && moving() && !aiming() &&
    !!get('stick').querySelector('i')!.style.transform, '抬手進圈取消，不會中斷左指')
  touch('moveZone', 'pointerup', 1)
  await begin('throw')
  touch('moveZone', 'pointerdown', 3)
  touch('moveZone', 'pointermove', 3, center('moveZone', 0, -32))
  touch('throw', 'pointerdown', 4)
  touch('throw', 'pointermove', 4, center('cancelZone'))
  // 沒有最後一個 move，抬手時方向才轉向上。
  touch('throw', 'pointerup', 4, center('throw', 0, -95))
  touch('throw', 'lostpointercapture', 4)
  touch('throw', 'pointerup', 4, center('throw', 0, -95))
  await waitFor('雙指施放', () => text('aState') !== '持鏢')
  check(moving() && !aiming(), '移動中最後座標出圈，上拖 95 px 仍投')
  touch('moveZone', 'pointerup', 3)
  await waitFor('直式結算', () => !get('banner').hidden)
  check(text('banner').includes('勝利') && text('banner').includes('去程') && text('go') === '立即再戰', '直式完整一局與死因')
  get('go').click()
  await painted()
  check(text('aState') === '持鏢' && get('banner').hidden && text('time') === '45' && !text('tip'), '立即再戰與首次提示不重複')

  for (const type of ['pointercancel', 'lostpointercapture', 'blur']) {
    touch('moveZone', 'pointerdown', 5)
    touch('throw', 'pointerdown', 6)
    if (type === 'blur') win().dispatchEvent(new Event(type))
    else touch('throw', type, 6)
    touch('throw', 'pointerup', 6)
    await painted()
    check(!moving() && !aiming() && text('aState') === '持鏢' && (type !== 'blur' || text('stage') === '暫停'),
      type + ' 清空雙指且沒有誤投')
  }
  get('go').click()
  await painted()
  touch('moveZone', 'pointerdown', 7)
  touch('throw', 'pointerdown', 8)
  frame.width = '800'
  frame.height = '360'
  await waitFor('旋轉暫停', () => text('stage') === '暫停' && !doc().body.classList.contains('portrait'))
  get('go').click()
  touch('throw', 'pointerup', 8)
  await delay(160)
  check(!moving() && !aiming() && text('aState') === '持鏢', '旋轉中斷，恢復後舊指放手無效')
}

async function landscapeTests(camera: Camera) {
  await begin('duel', true)
  touch('throw', 'pointerdown', 9)
  await painted()
  const wall = pixels()(screenPoint(camera, { x: c.pillars[0].x - c.pillar - c.blade, y: 0 }))
  check(wall.r > 200 && wall.g > 140 && wall.b < 150 && win().getComputedStyle(get('wheel')).visibility === 'visible',
    '按住出現方向盤，撞柱標記對準第一個接觸點')
  touch('throw', 'pointerup', 9, center('throw', -2, 4))
  touch('melee', 'pointerdown', 10)
  await waitFor('輕點投向對手，撞柱落地', () => text('aState') === '鏢落地')
  check(!aiming() && text('melee') === '踢擊' && text('throw') === '召回', '換招中斷長按，保留正確的召回與踢擊')
  touch('melee', 'pointerup', 10)
  await painted()
  check(text('melee') === '踢擊', '舊揮砍放手不會自動換成踢擊')
  touch('throw', 'pointerdown', 11)
  touch('throw', 'pointerup', 11)
  await waitFor('站定召回', () => text('aState') === '召回中')
  await waitFor('收回', () => text('aState') === '持鏢')
  check(text('throw') === '投擲' && text('melee') === '揮砍', '召回後復原持鏢動作')
  touch('throw', 'pointerdown', 14)
  touch('throw', 'pointermove', 14, center('throw', -95))
  touch('throw', 'pointerup', 14, center('throw', -95))
  await waitFor('橫向遠拖', () => text('aState') === '去程')
  check((get('throw') as HTMLButtonElement).disabled && text('throw') === '飛行中', '左拖 95 px 仍投，飛行中主鍵停用')
  get('pause').click()
  check(['slow', 'step', 'hitbox', 'trails'].every(target), '橫式選單可操作偵錯')
  for (const id of ['hitbox', 'trails', 'slow']) get(id).click()
  get('step').click()
  await painted()
  check(target('advance') && target('go') && text('stage').includes('刻'), '暫停逐步和繼續')
  get('advance').click()
  get('pause').click()
  for (const id of ['hitbox', 'trails', 'slow']) get(id).click()
  get('close').click()
}
async function shortTests() {
  await begin('throw')
  for (const [i, id] of ['melee', 'dash'].entries()) {
    touch(id, 'pointerdown', 12 + i)
    touch(id, 'pointermove', 12 + i, center(id, -160))
    touch(id, 'pointerup', 12 + i, center(id, -160))
    await waitFor(id + ' 冷卻', () => get(id).classList.contains('cooling'))
    check(!!get(id).querySelector('small')!.textContent && get(id).style.getPropertyValue('--fill') !== '100%',
      id + ' 拖 160 px 施放與冷卻環')
    if (!i) await waitFor('近戰恢復', () => !get(id).classList.contains('cooling'))
  }
}

async function desktopTests(camera: Camera) {
  get('menu').click()
  const buttons = [...get('bindings').querySelectorAll('button')]
  const dash = buttons.find(b => b.textContent!.startsWith('衝刺'))!
  const direct = buttons.find(b => b.textContent!.startsWith('指定衝刺'))!
  get('restore').click()
  dash.click()
  key('KeyQ')
  check(dash.textContent!.includes('Q') && direct.textContent!.includes('左 Shift'), '重綁衝突互換')
  dash.click()
  key('Space')
  const saved = text('keyNote').includes('已更新')
  if (saved) {
    check(JSON.parse(localStorage.getItem(storageKey)!).dash === 'Space', '只在測試入口保存按鍵')
  } else check(dash.textContent!.includes('空白鍵'), '停用儲存仍可改鍵')
  get('restore').click()
  get('close').click()
  await painted()
  check(text('hint').includes('左 Shift 衝刺') && text('hint').includes('Q 指定方向') &&
    (!saved || localStorage.getItem(storageKey) === null), '恢復預設與提示')
  get('menu').click()
  dash.click()
  get('resume').click()
  key('KeyZ')
  key('KeyZ', false)
  check(dash.textContent!.includes('左 Shift'), '離開選單清除尚未完成的重綁')
  const screen = (x: number, y: number) => screenPoint(camera, { x, y })
  // 衝刺起點的直線上有靜止對手，若不接揮砍，落地前就會被互推回坑內。
  await begin('dash')
  mouse('pointermove', screen(7, c.starts.dash.y))
  key('ShiftLeft')
  key('ShiftLeft', false)
  await waitFor('衝刺互推', () => !get('banner').hidden)
  check(text('banner').includes('跌出地面'), '靜止時左 Shift 沿滑鼠方向，保留互推墜落結果')
  const lane = c.starts.throw
  for (const direct of [false, true]) {
    await begin('throw')
    const move = direct ? 'KeyA' : 'KeyD', code = direct ? 'KeyQ' : 'ShiftLeft'
    mouse('pointermove', screen(direct ? 7 : -7, lane.y))
    key(move)
    key(code)
    key(code, false)
    key(move, false)
    await waitFor(code + ' 衝刺落地', () => get('aCd').style.width !== '100%' && text('aState') === '持鏢')
    const p = pixels()(screen(c.dash - lane.x, lane.y + 0.045))
    check(p.r < 100 && p.g > 210, direct ? 'Q 放手指定方向優先於移動' : '左 Shift 優先採用移動方向')
  }
  await begin('throw')
  key('KeyQ')
  key('Escape')
  key('KeyQ', false)
  key('Escape', false)
  await delay(160)
  check(get('aCd').style.width === '100%', 'Esc 放棄指定衝刺')
  key('KeyD')
  const aim = screen(c.starts.throw.x, c.starts.throw.y)
  mouse('pointerdown', aim)
  mouse('pointerup', aim)
  await delay(160)
  key('KeyD', false)
  await waitFor('桌機結算', () => !get('banner').hidden)
  check(text('banner').includes('勝利') && text('go') === '立即再戰', '桌機鍵鼠完整一局')
  get('go').click()
  await painted()
  check(get('banner').hidden && text('aState') === '持鏢' && text('time') === '45', '桌機再戰')
}

async function run() {
  await waitFor('遊戲初始化', () => !!doc()?.getElementById('aState')?.textContent)
  const { floor } = await layout(360, 800)
  await portraitTests(floor)
  const wide = await layout(800, 360)
  await landscapeTests(wide.camera)
  await layout(640, 280)
  await shortTests()
  await layout(820, 610)
  const { camera } = await layout(1280, 720)
  let original: string | null | undefined
  try { original = localStorage.getItem(storageKey) } catch { /* 測試無儲存環境。 */ }
  try {
    await desktopTests(camera)
  } finally {
    get('reset').click()
    if (typeof original === 'string') localStorage.setItem(storageKey, original)
    else if (original === null) localStorage.removeItem(storageKey)
  }
  log.textContent += '\n全部通過'
}
run().catch(e => { log.textContent += '\n失敗　' + String(e) })
