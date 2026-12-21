// 開場的場面，以及給 AI 腳本看的場面。

import { CTF_CONFIG, type CtfConfig } from './config.ts';
import { survey } from './routes.ts';
import { startFlagCycle } from './flag.ts';
import { generatePillarMap } from './pillars.ts';
import { normalizeMap } from './map.ts';
import { isValidSeed } from './random.ts';
import type { Character, CharacterView, GameMap, GameState, PublicGameState } from './types.ts';

/** 固定地圖只供實驗室相容入口使用。正式場次一律從種子產生。 */
export function initialState(
  config: CtfConfig = CTF_CONFIG,
  seed: number,
  fixedMap?: GameMap,
): GameState {
  const source = fixedMap ?? generatePillarMap(seed).map;
  if (!isValidSeed(seed)) {
    throw new RangeError(`種子必須是 0 到 4294967295 之間的整數，收到：${String(seed)}`);
  }
  const map = normalizeMap(source);
  map.safeFlagCells = survey(map).filter(c => c.allowed).map(({x,y}) => ({x,y}));
  if (map.safeFlagCells.length < 2) throw new RangeError('可用旗格不足兩個');
  const characters: Character[] = [
    {
      id: 'A1',
      team: 'A',
      position: { ...map.spawnPoints.A },
      hp: config.maxHp,
      respawnCountdown: 0,
      invulnerableRoundsLeft: 0,
      stationaryShots: 0,
      overheated: false,
    },
    {
      id: 'B1',
      team: 'B',
      position: { ...map.spawnPoints.B },
      hp: config.maxHp,
      respawnCountdown: 0,
      invulnerableRoundsLeft: 0,
      stationaryShots: 0,
      overheated: false,
    },
  ];
  if (config.moveShoot) {
    for (const character of characters) character.moveShootCooling = false;
  }
  const state: GameState = {
    map,
    round: 0,
    phase: 'regular',
    scores: { A: 0, B: 0 },
    knockdowns: { A: 0, B: 0 },
    characters,
    // 先放一個暫時的值，下面馬上照設定換成正確的階段
    flag: { status: 'hidden', roundsLeft: config.flagHiddenRounds },
    lastFlagSpawn: null,
    flagIdleRounds: 0,
    result: null,
    seed,
    rngState: seed,
  };
  // 隱藏回合數設成 0 時，開局就要抽位置（開場沒有事件清單，事件丟掉不用）
  startFlagCycle(state, config, []);
  return state;
}

/**
 * 公開的場面：拿掉種子和亂數狀態。地圖是公開的，會留著。
 * 給的是複本，拿到的人怎麼改都不會影響真正的場面。
 */
export function toPublicState(state: GameState | PublicGameState): PublicGameState {
  const { seed: _seed, rngState: _rngState, secondRng: _private, ...rest } = state as GameState & { secondRng?: number };
  return structuredClone(rest);
}

/**
 * 角色只取得當前公開快照與自身 ID。待提交動作由房間另存。
 */
export function getCharacterView(state: GameState | PublicGameState, characterId: string): CharacterView {
  return { state: toPublicState(state), selfId: characterId };
}
