import { move, compound, shoot, stay } from '../phase4/tactics.ts';
import { contestConfig, initialContestState, type CollisionRules, type GameState, type Team } from './engine.ts';

const pos = (x: number, y: number) => ({ x, y });
export const FIXTURE_SEED = 671001;

export function contestFixture(rules: CollisionRules, id: string, priority: Team = 'A'): GameState {
  const state = initialContestState(contestConfig(rules), FIXTURE_SEED, {
    width: 11, height: 11, walls: [], spawnPoints: { A: pos(0, 5), B: pos(10, 5) },
  });
  if (rules !== 'MC1') state.collisionPriority = priority;
  state.characters[0]!.position = pos(4, 5);
  state.characters[1]!.position = pos(6, 5);
  state.flag = { status: 'onGround', position: pos(5, 5) };
  if (id === 'non-flag' || id === 'collision-shot') state.flag = { status: 'onGround', position: pos(5, 8) };
  if (id === 'occupied-hit') state.characters[1]!.position = pos(5, 5);
  if (id === 'leading') {
    state.characters[0]!.position = pos(1, 4);
    state.characters[1]!.position = pos(1, 6);
    state.flag = { status: 'onGround', position: pos(1, 5) };
    state.scores.A = 2;
  }
  if (id === 'counter') state.collisionPriority = 'B';
  return state;
}

export const fixedCases = [
  { id: 'bounce', rules: 'MC1', A1: move('right'), B1: move('left') },
  { id: 'collision-shot', rules: 'MC1', A1: compound('right', 'right'), B1: move('left') },
  { id: 'collision-miss', rules: 'MC1', A1: compound('right', 'up'), B1: move('left') },
  { id: 'occupied-hit', rules: 'MC1', A1: compound('right', 'right'), B1: stay },
  { id: 'priority', rules: 'MC2', A1: move('right'), B1: move('left') },
  { id: 'flag', rules: 'MC3', A1: move('right'), B1: move('left') },
  { id: 'counter', rules: 'MC3', A1: shoot('right'), B1: move('left') },
  { id: 'non-flag', rules: 'MC3', A1: move('right'), B1: move('left') },
  { id: 'pickup', rules: 'MC3', A1: compound('right', 'right'), B1: compound('left', 'left') },
  { id: 'leading', rules: 'MC3', A1: move('down'), B1: move('up') },
  { id: 'leading-score', rules: 'MC3', A1: move('left'), B1: stay },
] as const;
