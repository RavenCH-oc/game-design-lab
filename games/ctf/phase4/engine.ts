import * as core from './dist/core/index.ts';
import { generatePillarMap } from './pillars.ts';
export * from './dist/core/index.ts';

export type Phase4Rules = 'G' | 'M' | 'GM';
export const phase4Config = (variant: Phase4Rules): core.CtfConfig => ({
  ...core.CTF_CONFIG,
  shootRange: 2,
  ...(variant !== 'G' ? { moveShoot: true } : {}),
});

export function createPhase4State(variant: Phase4Rules, seed: number, fixedMap?: core.GameMap): core.GameState {
  const map = fixedMap ?? (variant === 'M' ? undefined : generatePillarMap(seed).map);
  return core.createInitialState(phase4Config(variant), seed, map);
}

export function canShoot(state: core.PublicGameState, character: core.Character): boolean {
  return Boolean(character.position && !character.overheated && !character.moveShootCooling &&
    !(state.flag.status === 'carried' && state.flag.carrierId === character.id));
}
