import type { Mode } from '../bot.ts'
import { settings, type Start } from '../core/config.ts'
import { isMapId, type MapId } from '../core/maps.ts'
import { isActor, levels, type ActorId } from '../roster.ts'

export type Game = Start | 'royale'
type Launch = { actor: ActorId, map?: MapId, game: Game, level?: Mode, flat: boolean }
const gameId = (v: string | null): v is Game => v === 'royale' || !!v && Object.hasOwn(settings.starts,v)
const rival = (v: string | null): v is Mode => v === 'fixed' || v === 'still' || v === 'sparring' ||
  !!v && Object.hasOwn(levels,v)

// 兩個頁面只轉送遊戲選項，不複製整段網址或房間資訊。
export function readLaunch(params: URLSearchParams): Launch {
  const actor = params.get('actor'), map = params.get('map')
  const game = params.get('game'), level = params.get('level')
  return {
    actor: isActor(actor) ? actor : 'pip',
    map: isMapId(map) ? map : undefined,
    game: gameId(game) ? game : 'duel',
    level: rival(level) ? level : undefined,
    flat: params.get('view') === '2d',
  }
}

export function launchQuery({ actor, map, game, level, flat }: Launch) {
  const query = new URLSearchParams({ actor })
  if (map) query.set('map',map)
  if (game !== 'duel') query.set('game',game)
  if (level) query.set('level',level)
  if (flat) query.set('view','2d')
  return query.toString()
}
