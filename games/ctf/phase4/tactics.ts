import { createPhase4State, type Action, type FlagState, type GameState, type Phase4Rules, type Position } from './engine.ts';

const ground = (x: number, y: number): FlagState => ({ status: 'onGround', position: { x, y } });
const carried = (carrierId: string): FlagState => ({ status: 'carried', carrierId });
const p = (x: number, y: number): Position => ({ x, y });
export const move = (direction: 'up' | 'down' | 'left' | 'right') => ({ type: 'move', direction }) as const;
export const shoot = (direction: Extract<Action, { type: 'shoot' }>['direction']) => ({ type: 'shoot', direction }) as const;
export const compound = (
  moveDirection: Extract<Action, { type: 'moveShoot' }>['moveDirection'],
  shootDirection: Extract<Action, { type: 'moveShoot' }>['shootDirection'],
): Action => ({ type: 'moveShoot', moveDirection, shootDirection });
export const stay: Action = { type: 'stay' };

function fixture(a: Position, b: Position, flag: FlagState, variant: Phase4Rules = 'M', walls: Position[] = []): GameState {
  const fixed = { width: 11, height: 11, spawnPoints: { A: p(0, 5), B: p(10, 5) }, walls };
  const state = createPhase4State(variant, 641001, variant === 'M' ? fixed : undefined);
  state.characters[0]!.position = a;
  state.characters[1]!.position = b;
  state.flag = flag;
  return state;
}

export function tactics() {
  return [
    { id: '01-chase', variant: 'M', state: fixture(p(5, 4), p(6, 5), carried('B1')), a: compound('right', 'down'), b: stay },
    { id: '02-dodge', variant: 'M', state: fixture(p(5, 4), p(6, 5), carried('B1')), a: compound('right', 'down'), b: move('right') },
    { id: '03-long-shot', variant: 'M', state: fixture(p(4, 4), p(6, 4), ground(5, 4)), a: shoot('right'), b: stay },
    { id: '04-diagonal', variant: 'M', state: fixture(p(4, 4), p(5, 5), carried('B1')), a: shoot('downRight'), b: stay },
    { id: '05-pure-move', variant: 'M', state: fixture(p(4, 4), p(8, 8), ground(5, 2)), a: move('right'), b: move('up') },
    { id: '06-cooldown', variant: 'M', state: fixture(p(4, 4), p(6, 4), ground(5, 2)), a: compound('right', 'up'), b: stay },
    { id: '07-simultaneous', variant: 'M', state: fixture(p(4, 4), p(5, 6), ground(5, 2)), a: compound('down', 'right'), b: compound('up', 'left') },
    { id: '08-collision', variant: 'M', state: fixture(p(4, 4), p(6, 4), ground(5, 2)), a: compound('right', 'right'), b: compound('left', 'left') },
    { id: '09-pickup', variant: 'M', state: fixture(p(4, 4), p(6, 4), ground(5, 4)), a: compound('right', 'right'), b: stay },
    { id: '10-carrier', variant: 'M', state: fixture(p(4, 4), p(6, 4), carried('A1')), a: compound('right', 'right'), b: stay },
    { id: '11-status', variant: 'M', state: fixture(p(4, 4), p(6, 4), ground(5, 2)), a: compound('right', 'right'), b: stay },
    { id: '12-pillar-escape', variant: 'G', state: fixture(p(5, 5), p(7, 2), carried('A1'), 'G'), a: move('left'), b: move('down') },
    { id: '13-exposed', variant: 'G', state: fixture(p(3, 4), p(2, 3), carried('A1'), 'G'), a: move('left'), b: shoot('down') },
    { id: '14-apparent-dominance', variant: 'M', state: fixture(p(4, 4), p(6, 4), ground(5, 2)), a: compound('right', 'right'), b: stay },
  ] satisfies { id: string; variant: Phase4Rules; state: GameState; a: Action; b: Action }[];
}
