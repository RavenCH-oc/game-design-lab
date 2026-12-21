export type * from './types.ts';
export type { CtfConfig } from './config.ts';
export { fnv1a } from './random.ts';
export { settle } from './resolve.ts';
export { shootRangeOf } from './shootRange.ts';
export { isScoringCell, scoringCells } from './scoreRow.ts';
export { DIRECTIONS, SHOT_DIRECTIONS, rangeInDirection, otherTeam, step, samePosition } from './board.ts';

import type { Character, PublicGameState } from './types.ts';

export function canShoot(state: PublicGameState, character: Character): boolean {
  return Boolean(character.position && !character.overheated && !character.moveShootCooling &&
    !(state.flag.status === 'carried' && state.flag.carrierId === character.id));
}
