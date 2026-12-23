import { readFileSync, readdirSync } from 'node:fs'
import { expect, it } from 'vitest'
import { island2Version, legacyVersion, replay, type Frame, type Replay, type Result } from '../index.ts'

type Compressed = Omit<Replay, 'frames'> & { ticks: number, changes: [number, Frame][], result: Result }
function restore(url: URL) {
  const record: Compressed = JSON.parse(readFileSync(url, 'utf8'))
  const changes = new Map(record.changes)
  let current: Frame
  const frames = Array.from({ length: record.ticks }, (_, i) => {
    const value = changes.get(i)
    if (value) current = value
    return current
  })
  return { record, run: replay({ ...record, frames } as Replay) }
}

for (const [version, dirs, count] of [
  [legacyVersion, ['results/base', 'results/trial1', 'results/holdout'], 15],
  [island2Version, ['trials/island-2/explore', 'trials/island-2/validation'], 5],
] as const) {
  it(version + ' 已保存代表回放逐一核對終局、刻數與設定', () => {
    let n = 0
    for (const folder of dirs) {
      const root = new URL('../' + folder + '/', import.meta.url)
      for (const file of readdirSync(root).filter(name => /-[01]\.json$/.test(name))) {
        const { record, run } = restore(new URL(file, root))
        expect(run.state.version).toBe(version)
        expect(run.state.brake).toBe(version === legacyVersion ? 'A48' : record.brake)
        expect(run.state.result).toEqual(record.result)
        expect(run.state.tick).toBe(record.ticks)
        n++
      }
    }
    expect(n).toBe(count)
  })
}

it('C150 反例是互推跨過坑線，舊版同類事件不新增欄位', () => {
  const file = new URL('../trials/island-2/explore/C150-sparring-220011-0.json', import.meta.url)
  const { run } = restore(file)
  expect(run.state.tick).toBe(183)
  expect(run.events.at(-1)).toContainEqual({ type: 'death', id: 'A', cause: 'fall', fallKind: 'body' })
  const old = restore(new URL('../results/base/40778-1.json', import.meta.url))
  expect(old.run.events.at(-1)).toContainEqual({ type: 'death', id: 'A', cause: 'fall' })
})
