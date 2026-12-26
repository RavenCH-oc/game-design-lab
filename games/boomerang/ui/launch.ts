import type { Mode } from '../bot.ts'
import { settings, type Start } from '../core/config.ts'
import { getMap, isMapId, type MapId } from '../core/maps.ts'
import { isActor, levels, type ActorId, type Level } from '../roster.ts'

export type Game = Start | 'royale'
export const initialOpponents: Readonly<Record<Game,Mode>> = Object.freeze({
  duel:'normal', royale:'easy', block:'fixed', throw:'still', dash:'still',
})
type Launch = { actor: ActorId, map?: MapId, game: Game, level?: Mode, flat: boolean, wide?: true }
const gameId = (v: string | null): v is Game => v === 'royale' || !!v && Object.hasOwn(settings.starts,v)
const rival = (v: string | null): v is Mode => v === 'fixed' || v === 'still' || v === 'sparring' ||
  !!v && Object.hasOwn(levels,v)

// 普通會試繞側。其他三檔只有在有內坑的場地才會啟用不同的尋路。
export function trialLevel(game: Game, mode: Mode | undefined, map: MapId): Level | undefined {
  if (game !== 'royale') return
  const level = mode ?? initialOpponents.royale
  if (Object.hasOwn(levels,level) && (level === 'normal' || getMap(map).holes.length)) return level as Level
}

// 兩個頁面只轉送遊戲選項，不複製整段網址或房間資訊。
export function readLaunch(params: URLSearchParams): Launch {
  const actor = params.get('actor'), map = params.get('map')
  const game = params.get('game'), level = params.get('level')
  const setup: Launch = {
    actor: isActor(actor) ? actor : 'pip',
    map: isMapId(map) ? map : undefined,
    game: gameId(game) ? game : 'duel',
    level: rival(level) ? level : undefined,
    flat: params.get('view') === '2d',
  }
  // 漏填難度時依局前預設判斷。明示無效代號則不啟用試驗。
  if (params.get('bots') === 'flank' && (level===null || setup.level) &&
      trialLevel(setup.game,setup.level,setup.map ?? 'harbor-1')) setup.wide = true
  return setup
}

export function launchQuery({ actor, map, game, level, flat, wide }: Launch) {
  const query = new URLSearchParams({ actor })
  if (map) query.set('map',map)
  if (game !== 'duel') query.set('game',game)
  if (level) query.set('level',level)
  if (wide && trialLevel(game,level,map ?? 'harbor-1')) query.set('bots','flank')
  if (flat) query.set('view','2d')
  return query.toString()
}
