import * as ep from '../playtest/dist/eight/core/index.ts';
import * as core from './dist/core/index.ts';
export * from './dist/core/index.ts';
export { canShoot } from '../phase4/engine.ts';

export type CollisionRules = 'MC1' | 'MC2' | 'MC3';
export type ContestRules = CollisionRules | 'EP-N';
export type DiagnosticRules = ContestRules | 'M';

const contest = { MC1: 'shortShot', MC2: 'emptyCell', MC3: 'groundFlag' } as const;
export function contestConfig(rules: DiagnosticRules, base: core.CtfConfig = core.CTF_CONFIG): core.CtfConfig {
  const { moveShoot: _moveShoot, contest: _contest, ...settings } = base;
  return { ...settings, shootRange: 2,
    ...(rules === 'EP-N' ? {} : { moveShoot: true }),
    ...(rules === 'EP-N' || rules === 'M' ? {} : { contest: contest[rules] }) };
}

export function initialContestState(config: core.CtfConfig, seed: number, map?: core.GameMap): core.GameState {
  return config.moveShoot ? core.createInitialState(config, seed, map) : ep.createInitialState(config, seed, map);
}

// EP-N 的實際及假想回合都呼叫原 E+P 結算。
export function resolveContestRound(state: core.GameState, actions: core.ActionMap, config: core.CtfConfig): core.ResolveOutput {
  return config.moveShoot ? core.resolveRound(state, actions, config) :
    ep.resolveRound(state, actions as ep.ActionMap, config);
}
