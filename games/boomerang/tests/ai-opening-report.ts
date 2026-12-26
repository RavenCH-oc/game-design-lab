// 唯讀檢查與分組報表。序號內四次換席、跨圖共用策略種子，不把這些列視為各自獨立。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import type { Low } from './ai-opening-bot.ts'
import type { OpeningInfo, Row } from './ai-opening.ts'

const folder = new URL('../trials/ai/opening/data/', import.meta.url)
const keys = ['screen', 'refine', 'verify', 'holdout', 'legacy-still', 'legacy-mobile']
export function openGroup(name: string) {
  assert.ok(keys.includes(name), '請指定組別 ' + keys.join(' / '))
  const read = (ext: string) => gunzipSync(readFileSync(new URL(name + ext, folder))).toString('utf8')
  const info = JSON.parse(read('.json.gz')) as OpeningInfo
  const [columns, ...lines] = read('.csv.gz').trim().split('\n')
  const fields = columns!.split(',')
  const rows = lines.map(line => {
    const cells = line.split(',')
    assert.equal(cells.length, fields.length)
    return Object.fromEntries(cells.map((v, i) => [fields[i]!, v && Number.isFinite(+v) ? +v : v])) as Row
  })
  assert.equal(info.games, rows.length)
  assert.equal(info.key, name)
  assert.ok(rows.every(r => !r.illegal && !r.mismatch))
  return { rows, info }
}

type Table = OpeningInfo['tables'][number]
function spread(t: Table) {
  const s = t.side.split('|').map(Number)
  return 4 * (Math.max(...s) - Math.min(...s))
}

// 風險只在對應組別評估。靜止席不會攻擊，不能拿沒出招比例評分。
export function assess(info: OpeningInfo, mode: Low, label: string) {
  assert.ok(!info.plan.legacy, '舊樣本只覆核原案例')
  function pair(role: string) {
    const group = mode + '/' + role
    const get = (name: string) => info.tables.find(t => t.group === group && t.label === name)!
    return [get('base'), get(label)] as const
  }
  const [s0, s] = pair('still'), [m0, m] = pair('sparring'), [h0, h] = pair('same')
  const n = m.n, minLife = mode === 'easy' ? 168 : 126
  const risk = m.maps.filter(t => t.early * 4 > t.n || t.silent * 10 > t.n).map(t => t.map)
  const staticRisk = s.maps.filter(t => t.early * 4 > t.n || t.median < minLife).map(t => t.map)
  const fails: string[] = []
  const counter = m.counter - m0.counter, response = m.response - m0.response
  const us = info.costs.find(t => t.label === label + '/' + mode)!.decisions.us
  if ((m0.early - m.early) * 100 < 8 * n && !(m0.early * 4 <= n && m0.early >= m.early)) fails.push('可動早退')
  if ((s.early - s0.early) * 20 > n) fails.push('靜止早退')
  if (Math.max(counter, response) < 0 || Math.min(counter, response) * 10 < -n) fails.push('反制')
  if ((spread(m) - spread(m0)) * 10 > n) fails.push('席差')
  if ((h0.all - h.all) * 10 > n) fails.push('四人出手')
  if ((h.draw - h0.draw) * 20 > n) fails.push('全滅')
  const batch = [s, m, h]
  if (info.plan.mixed) batch.push(info.tables.find(t => t.group === 'mixed/mixed' && t.label === label)!)
  if (batch.some(t => t.time || t.gap95 > 240 || t.gapMax > 420)) fails.push('空檔')
  if (us > 2000) fails.push('決策')
  return { mode, label, n, early: m.early, silent: m.silent, saved: m.saved, lost: m.lost,
    still: s.early, life: s.median, counter, response, all: h.all - h0.all, draw: h.draw - h0.draw,
    gap95: Math.max(...batch.map(b => b.gap95)), max: Math.max(...batch.map(b => b.gapMax)),
    us, fails, risk, staticRisk }
}

export function details(rows: Row[], group: string, label: string) {
  const chosen = (l: string) => rows.filter(r => r.mode + '/' + r.role === group && r.label === l)
  const test = chosen(label), base = chosen('base')
  assert.equal(test.length, base.length)
  assert.ok(test.length, '請指定已登錄的難度、對手與策略')
  const pairs = test.map((trial, i) => {
    const original = base[i]!
    for (const k of ['map', 'serial', 'seed', 'turn', 'strategies', 'seat'] as const) {
      assert.equal(trial[k], original[k])
    }
    return { trial, delta: original.early - trial.early }
  })
  function report(by: string, part: typeof pairs) {
    const n = part.length
    const count = (fn: (r: Row) => unknown) => part.filter(p => fn(p.trial)).length
    const early = count(r => r.early), win = count(r => r.winner === r.seat), draw = count(r => r.winner === 'draw')
    const life = part.map(p => p.trial.survival).sort((a, b) => a - b)[Math.ceil(n / 2) - 1]!
    const causes = ['out', 'back', 'slash', 'kick', 'fall', 'collapse'].map(k => count(r => r.cause === k)).join('|')
    return { by, n, early, silent: count(r => r.silent), life, saved: part.filter(p => p.delta > 0).length,
      lost: part.filter(p => p.delta < 0).length, counter: count(r => r.parries || r.pushes),
      response: count(r => r.response), win, draw, lose: n - win - draw, causes }
  }
  const summary = [report('全部', pairs)]
  for (const key of ['map', 'seat', 'serial'] as const) {
    for (const id of new Set(test.map(r => r[key]))) summary.push(report(String(id), pairs.filter(p => p.trial[key] === id)))
  }
  return summary
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [name, group, label] = process.argv.slice(2)
  const { rows, info } = openGroup(name ?? '')
  if (group && label) console.table(details(rows, group, label))
  else if (!info.plan.legacy) {
    for (const mode of ['easy', 'normal'] as const) {
      for (const choice of Object.keys(info.plan.plans).slice(1)) console.log(JSON.stringify(assess(info, mode, choice)))
    }
  } else {
    for (const t of info.tables) console.log(t.group, t.label, details(rows, t.group, t.label)[0])
  }
}
