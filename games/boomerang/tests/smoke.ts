// 僅供本機 --check。透過實際 iframe 與合成輸入測試，不讀寫遊戲內部狀態。
const frame = document.querySelector('iframe')!
const log = document.querySelector('pre')!
function check(ok: boolean, name: string) {
  if (!ok) throw Error(name)
  log.textContent += '\n通過　' + name
}
async function run() {
  if (frame.contentDocument?.readyState !== 'complete' || !frame.contentDocument.querySelector('canvas')) {
    await new Promise<void>(resolve => { frame.onload = () => resolve() })
  }
  const doc = frame.contentDocument!, win = frame.contentWindow!
  const get = (id: string) => doc.getElementById(id)!
  const text = (id: string) => get(id).textContent ?? ''
  const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
  const choose = (value: string) => {
    const s = get('start') as HTMLSelectElement
    s.value = value
    s.dispatchEvent(new Event('change'))
  }
  function touch(id: string, type: string, pointerId: number, x = 0, y = 0) {
    const r = get(id).getBoundingClientRect()
    get(id).dispatchEvent(new PointerEvent('pointer' + type, {
      bubbles: true, pointerId, pointerType: 'touch', clientX: r.left + r.width / 2 + x, clientY: r.top + r.height / 2 + y,
    }))
  }
  function layout(label: string) {
    const targets = ['stick', 'dash', 'melee', 'throw', 'go', 'menu', 'pause', 'reset', 'start']
    check(targets.every(id => {
      const r = get(id).getBoundingClientRect()
      return r.width >= 44 && r.height >= 44 && r.left >= 0 && r.right <= win.innerWidth && r.bottom <= win.innerHeight
    }), label + ' 按鈕與範圍')
  }
  await delay(200)
  layout('360 × 740')
  choose('throw')
  get('go').click()
  await delay(120)
  touch('stick', 'down', 1, 24)
  touch('throw', 'down', 2)
  touch('throw', 'move', 2, -95)
  touch('throw', 'up', 2, -95)
  await delay(100)
  check(text('aState') === '持鏢' && !!get('stick').querySelector('i')!.style.transform, '滑出取消保留左手移動')
  touch('throw', 'down', 3)
  touch('throw', 'up', 3, 20)
  await delay(200)
  check(['蓄力中','去程'].includes(text('aState')), '雙指移動及拖曳投擲')
  touch('stick', 'up', 1)
  await delay(900)
  check(text('banner').includes('勝利') && text('banner').includes('去程'), '完整一局與死因')
  get('go').click()
  await delay(130)
  check(text('aState') === '持鏢' && !!get('banner').hidden && text('time') === '45', '立即再戰')
  touch('stick', 'down', 7, 22)
  touch('dash', 'down', 8)
  win.dispatchEvent(new Event('blur'))
  await delay(120)
  check(!get('stick').querySelector('i')!.style.transform && !get('dash').classList.contains('dragging')
    && text('stage') === '暫停', '失焦中斷雙指並暫停')
  get('reset').click()
  frame.width = '800'
  frame.height = '360'
  await delay(240)
  layout('800 × 360')
  get('go').click()
  await delay(150)
  touch('melee', 'down', 9)
  touch('melee', 'up', 9)
  await delay(160)
  check(text('melee') !== '揮砍', '橫式近戰冷卻')
  await delay(400)
  touch('dash', 'down', 10)
  touch('dash', 'up', 10, 0, 26)
  await delay(260)
  check(text('dash') !== '衝刺', '橫式指定衝刺')
  get('reset').click()
  frame.width = '1100'
  frame.height = '670'
  await delay(200)
  get('go').click()
  await delay(120)
  const board = doc.querySelector('canvas')!, r = board.getBoundingClientRect()
  win.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD' }))
  for (const type of ['pointerdown', 'pointerup']) {
    board.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'mouse', button: 0,
      clientX: r.left + r.width * 0.7, clientY: r.top + r.height / 2 - Math.min(r.width / 19.8, r.height / 10.9) * 1.179 }))
  }
  await delay(200)
  win.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyD' }))
  await delay(900)
  check(text('banner').includes('勝利') && text('go') === '立即再戰', '桌機鍵鼠投擲勝利')
  get('reset').click()
  log.textContent += '\n全部通過'
}
run().catch(e => { log.textContent += '\n失敗　' + String(e) })
export {}
