// 這個角色現在的射程。
// AI、對打指令、網頁、結算都用這一個函式，不各寫一份。

import type { CtfConfig } from './config.ts';
import type { Character } from './types.ts';

/**
 * 這回合的射程 = 射擊距離減掉「回合開始時的原地連射次數」，最少是最短射程。
 * 剛移動過的第一槍直射 2 格，第二槍起直射 1 格。
 * 「原地連射懲罰」關掉時永遠是射擊距離。
 */
export function shootRangeOf(character: Pick<Character, 'stationaryShots'>, config: CtfConfig): number {
  if (!config.stationaryShotPenalty) return config.shootRange;
  return Math.max(config.minShootRange, config.shootRange - character.stationaryShots);
}
