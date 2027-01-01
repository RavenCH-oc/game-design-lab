import type { Bot, DuelSeat, Mode, Series, Start } from '../index.ts'

export type MasterMode = 'M0' | 'M1'

// 僅在新版單人開局使用。切換難度或離開 S2 即清除，與回放及房間無關。
export function masterMode(series: Series | undefined, mode: Mode, start: Start, choice: unknown): MasterMode | undefined {
  if (series !== 'S2' || mode !== 'master' || start !== 'duel') return
  return choice === 'M1' ? 'M1' : 'M0'
}

// 一局一份。研究另可換席與使用固定近距起點。攔截刻只供當局提示與研究統計。
export function masterInput(original: Bot, seat: DuelSeat, mode: MasterMode) {
  const removed: number[] = []
  const decide: Bot = sight => {
    const input = original(sight)
    const { world, self } = sight
    if (mode !== 'M1' || self !== seat || world.series !== 'S2' || world.players.length !== 2 ||
        world.trial?.tactics !== 'original' || input.action?.kind !== 'slash') return input
    const copy = { ...input }
    delete copy.action
    removed.push(world.tick + 1)
    return copy
  }
  return { decide, removed }
}
