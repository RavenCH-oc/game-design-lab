export type Slot = 'throw' | 'melee' | 'dash'
export type Key = 'up' | 'left' | 'down' | 'right' | Slot | 'direct' | 'cancel'
export type Bindings = Record<Key, string>
export const labels: Bindings = {
  up: '上', left: '左', down: '下', right: '右', throw: '投擲', melee: '近戰',
  dash: '衝刺', direct: '指定衝刺', cancel: '取消',
}
export const defaults: Readonly<Bindings> = {
  up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD',
  throw: 'Mouse0', melee: 'Mouse2', dash: 'ShiftLeft', direct: 'KeyQ', cancel: 'Escape',
}
export const keys = Object.keys(defaults) as Key[]
export const storageKey = 'boomerang.keys.v1'

const names: Record<string, string> = {
  Mouse0: '左鍵', Mouse1: '中鍵', Mouse2: '右鍵', ShiftLeft: '左 Shift', ShiftRight: '右 Shift',
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc', Space: '空白鍵',
}
export function keyName(code: string) {
  return names[code] ?? code.replace(/^(Key|Digit)/, '')
}
export function validCode(code: unknown): code is string {
  return typeof code === 'string' && (Object.hasOwn(names, code) ||
    /^(Key[A-Z]|Digit[0-9]|Numpad[0-9]|Enter|Backspace|Backquote|BracketLeft|BracketRight|Backslash|Comma|Equal|Minus|Period|Quote|Semicolon|Slash)$/.test(code))
}

export function assign(bindings: Bindings, key: Key, code: string) {
  if (!validCode(code) || code === 'Escape') return false
  const other = keys.find(k => bindings[k] === code)
  if (other) bindings[other] = bindings[key]
  bindings[key] = code
  return true
}

// 僅讀寫這九項。取得 localStorage 本身可能因 iframe 安全設定而拋出例外。
type StorageAccess = () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const browserStore: StorageAccess = () => window.localStorage
export function loadKeys(access: StorageAccess = browserStore): Bindings {
  try {
    const data: unknown = JSON.parse(access().getItem(storageKey) ?? 'null')
    if (data && typeof data === 'object' && !Array.isArray(data) && Object.keys(data).length === keys.length) {
      const saved = data as Record<string, unknown>
      const codes = keys.map(key => saved[key])
      if (codes.every(validCode) && new Set(codes).size === keys.length) return { ...defaults, ...saved }
    }
  } catch { /* 儲存空間被停用或內容損毀時仍能遊玩。 */ }
  return { ...defaults }
}

export function saveKeys(bindings: Bindings, access: StorageAccess = browserStore) {
  try {
    if (keys.every(k => bindings[k] === defaults[k])) access().removeItem(storageKey)
    else access().setItem(storageKey, JSON.stringify(Object.fromEntries(keys.map(k => [k, bindings[k]]))))
    return true
  } catch { return false }
}
