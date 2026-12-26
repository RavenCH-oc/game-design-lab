import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { arenaVersion, replay, type Frame, type Replay, type Result } from '../index.ts'
import { aiRoot, readStudy } from './ai-records.ts'

type RecordFile = Omit<Extract<Replay, { version: typeof arenaVersion }>, 'frames'> & {
  game: number, ticks: number, changes: [number, Frame][], result: Result, digest: string,
}

it('保留組首個簡單勝大師、困難回程反擊，以及所有失足局重播', () => {
  const file = new URL('data/confirm-cases.json.gz', aiRoot)
  const cases: { game: number, record: Replay, digest: string }[] =
    JSON.parse(gunzipSync(readFileSync(file)).toString('utf8'))
  const rows = readStudy('confirm')
  const victories = rows.filter(r => r.opponent === 'master' && r.result === 'W')
  expect(cases.map(c => c.game)).toEqual([
    victories.find(r => r.mode === 'easy')?.game,
    victories.find(r => r.mode === 'hard' && r.reason === 'back')?.game,
    ...rows.filter(r => r.death === 'fall').map(r => r.game),
  ])
  for (const { game, record, digest } of cases) {
    const rowsForGame = rows.filter(r => r.game === game)
    const { state, events } = replay(record)
    expect(state.mapId).toBe(rowsForGame[0]!.map)
    expect(state.tick).toBe(rowsForGame[0]!.duration)
    expect(state.result?.winner).toBe(rowsForGame.find(r => r.result === 'W')?.seat)
    expect(state.result?.reason).toBe(rowsForGame[0]!.reason)
    expect(createHash('sha256').update(JSON.stringify(events)).digest('hex')).toBe(digest)
  }
})

for (const [suite, folder, count] of [
  ['mix', 'data/mix-replays/', 1],
  ['validate', 'data/validate-replays/', 4],
  ['confirm', 'replays/', 4],
] as const) {
  it(suite + ' 代表回放核對取樣順序、席位、逐刻事件摘要與終局', () => {
    const dir = new URL(folder, aiRoot)
    const files = readdirSync(dir).filter(f => f.endsWith('.json'))
    expect(files).toHaveLength(count)
    const seats = readStudy(suite)
    for (const file of files) {
      const record: RecordFile = JSON.parse(readFileSync(new URL(file, dir), 'utf8'))
      const rows = seats.filter(r => r.game === record.game)
      const first = seats.find(r => {
        if (suite === 'mix') return r.illegal
        if (r.mode !== 'master') return false
        return file === (r.opponent === 'ffa' ? 'ffa.json' : 'master-' + r.result + '.json')
      })
      expect(first?.game).toBe(record.game)
      expect(rows).toHaveLength(record.seats)
      expect(rows[0]?.map).toBe(record.mapId)
      expect(rows[0]?.duration).toBe(record.ticks)
      expect(rows.find(r => r.result === 'W')?.seat ?? null).toBe(record.result.winner)
      const changes = new Map(record.changes)
      const frames: Frame[] = []
      for (let i = 0; i < record.ticks; i++) {
        const frame = changes.get(i) ?? frames[i - 1]
        if (!frame) throw Error('回放缺首幀')
        frames.push(frame)
      }
      const { state, events } = replay({ ...record, frames })
      expect(state.tick).toBe(record.ticks)
      expect(state.result).toEqual(record.result)
      expect(createHash('sha256').update(JSON.stringify(events)).digest('hex')).toBe(record.digest)
      if (suite === 'mix') {
        expect(events[185]).toContainEqual({ type: 'recallRejected', id: 'A', reason: 'moving' })
      }
    }
  })
}
