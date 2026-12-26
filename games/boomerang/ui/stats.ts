import { getMap, type MapId } from '../core/maps.ts'
import { levels } from '../roster.ts'
import { gameInfo, type Brake, type Event, type Input, type Mode, type Move, type RecallReject,
  type RecallStop, type Start } from '../index.ts'
import type { TouchSettings } from './gesture.ts'

export const rejectText: Record<RecallReject, string> = {
  moving: '仍在移動', occupied: '已有待發招式', unavailable: '鏢已離地', expired: '等待逾時', canceled: '已撤回',
}
export const stopText: Record<RecallStop, string> = {
  move: '移動', cancel: '主動取消', body: '互推', kick: '受踢', pickup: '已拾鏢',
}
const moves: Record<Move, string> = { throw: '投擲', recall: '召回', slash: '揮砍', kick: '踢擊', dash: '衝刺' }
type Setup = TouchSettings & { start: Start, mode: Mode, brake: Brake, mapId?: MapId }
const releaseTicks = 8
function groupName(setup: Setup, touch: boolean, desktop: boolean) {
  const { start, mode, brake, sensitivity, melee, dash } = setup
  const game = { duel: '對戰', throw: '投擲練習', block: '格擋練習', dash: '衝刺練習' }[start]
  const opponent = { ...levels, sparring: '陪練', still: '靜止', fixed: '固定投擲' }[mode]
  const controls = touch ? desktop ? '混合' : '觸控' : desktop ? '鍵鼠' : '無輸入'
  return [game + '／' + opponent, ...(setup.mapId ? [getMap(setup.mapId).name] : []), controls, brake, { low: '低', standard: '標準', high: '高' }[sensitivity],
    melee === 'press' ? '按斬' : '拖斬', dash === 'press' ? '按衝' : '拖衝'].join(' · ')
}

function empty() {
  return {
    games: 0, wins: 0, ticks: 0, walk: 0, release: 0, dash: 0, body: 0, kick: 0, collapse: 0,
    throws: 0, hits: 0, walls: 0, gestures: 0, canceled: 0, slashes: 0, parries: 0,
    recalls: 0, rejected: 0, interrupted: 0, submissions: 0, delay: 0,
  }
}
type Counts = ReturnType<typeof empty>
type Sample = { counts: Counts, reasons: Record<string, number>, latency: Partial<Record<Move, { n: number, ms: number }>> }
function sample(): Sample { return { counts: empty(), reasons: {}, latency: {} } }
function addDelay(row: Sample, kind: Move, ms: number, n = 1) {
  const item = row.latency[kind] ??= { n: 0, ms: 0 }
  item.n += n
  item.ms += ms
}
function merge(row: Sample, current: Sample) {
  for (const key of Object.keys(current.counts) as (keyof Counts)[]) row.counts[key] += current.counts[key]
  for (const [reason, n] of Object.entries(current.reasons)) row.reasons[reason] = (row.reasons[reason] ?? 0) + n
  for (const kind of Object.keys(current.latency) as Move[]) {
    const { n, ms } = current.latency[kind]!
    addDelay(row, kind, ms, n)
  }
}

// 不保留逐刻輸入、個別對局、時間戳或識別碼。未打完即重開的樣本不混進完局統計。
export function statistics() {
  const groups = new Map<string, Sample>()
  let current = sample(), touch = false, desktop = false, moving = false, release = -Infinity, excluded = false
  function begin() {
    current = sample()
    touch = desktop = moving = excluded = false
    release = -Infinity
  }
  function reason(name: string) {
    current.reasons[name] = (current.reasons[name] ?? 0) + 1
  }
  function rejected(why: RecallReject) {
    current.counts.rejected++
    reason('拒絕 · ' + rejectText[why])
  }
  return {
    groups, begin, rejected,
    reset(inProgress: boolean) {
      groups.clear()
      begin()
      excluded = inProgress
    },
    use(source: 'touch' | 'desktop') {
      if (source === 'touch') touch = true
      else desktop = true
    },
    submit(kind: Move, delay: number) {
      current.counts.submissions++
      current.counts.delay += delay
      addDelay(current, kind, delay)
    },
    gesture(canceled: boolean) {
      current.counts.gestures++
      if (canceled) current.counts.canceled++
    },
    tick(setup: Setup, tick: number, input: Input, events: Event[]) {
      if (excluded) return
      const c = current.counts
      if (moving && !input.move) release = tick
      moving = !!input.move
      if (moving || input.cancel) release = -Infinity
      for (const e of events) {
        if (e.type === 'end') {
          c.games++
          if (e.result.winner === 'A') c.wins++
          c.ticks += tick
          const name = groupName(setup, touch, desktop)
          const row = groups.get(name) ?? sample()
          merge(row, current)
          groups.delete(name)
          groups.set(name, row)
          excluded = true
        } else if (e.type === 'death' && e.id === 'B' && (e.cause === 'out' || e.cause === 'back')) c.hits++
        else if ('id' in e && e.id === 'A') {
          if (e.type === 'death') {
            if (e.fallKind) c[e.fallKind]++
            if (e.fallKind === 'walk' && tick - release < releaseTicks) c.release++
            if (e.cause === 'kick' || e.cause === 'collapse') c[e.cause]++
          } else if (e.type === 'launch') c.throws++
          else if (e.type === 'wall') c.walls++
          else if (e.type === 'parry') c.parries++
          else if (e.type === 'action') {
            if (e.kind === 'slash') c.slashes++
            if (e.kind === 'recall') c.recalls++
            if (e.kind === 'dash' || e.kind === 'recall') release = -Infinity
          } else if (e.type === 'recallRejected') rejected(e.reason)
          else if (e.type === 'interrupt') {
            c.interrupted++
            if (e.reason) reason('中斷 · ' + stopText[e.reason])
          }
        }
      }
    },
  }
}

function rate(n: number, total: number) {
  return total ? (100 * n / total).toFixed(1) + '% (' + n + '/' + total + ')' : '樣本不足'
}
function timing(ms: number, n: number) {
  return n ? (ms / n).toFixed(1) + ' ms (' + n + ' 次)' : '樣本不足'
}
export function summary(row: Sample): [string, string][] {
  const c = row.counts
  const lines: [string, string][] = [
    ['完成場數', String(c.games)], ['勝率', rate(c.wins, c.games)],
    ['平均存活', (c.ticks / c.games / gameInfo.hz).toFixed(2) + ' 秒'],
    ['步行墜落', rate(c.walk, c.games)], ['其中鬆手後 8 刻內', rate(c.release, c.walk)],
    ['衝刺墜落', rate(c.dash, c.games)], ['互推墜落', rate(c.body, c.games)],
    ['受踢墜落', rate(c.kick, c.games)], ['塌陷', rate(c.collapse, c.games)],
    ['投擲命中', rate(c.hits, c.throws)], ['撞柱', rate(c.walls, c.throws)],
    ['手勢取消', rate(c.canceled, c.gestures)], ['召回拒絕', rate(c.rejected, c.recalls + c.rejected)],
    ['召回中斷', rate(c.interrupted, c.recalls)], ['格擋成功', rate(c.parries, c.slashes)],
    ['按下至送招', timing(c.delay, c.submissions)],
  ]
  for (const kind of Object.keys(row.latency) as Move[]) {
    const { n, ms } = row.latency[kind]!
    lines.push([moves[kind] + '延遲', timing(ms, n)])
  }
  for (const [reason, n] of Object.entries(row.reasons)) lines.push([reason, n + ' 次'])
  return lines
}
