import { DIRECTIONS, isEnemySpawn, isInsideBoard, isWall, samePosition, step,
  type Direction, type GameMap, type Position, type Team } from '../../games/ctf/core/index.ts';
import type { Action } from '../../games/ctf/playtest/rules.ts';

export const KEY_MOVES: Readonly<Partial<Record<string, Direction>>> = { w: 'up', a: 'left', s: 'down', d: 'right' };
export const KEY_SHOTS: Readonly<Partial<Record<string, Direction>>> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

interface InputContext {
  position: Position;
  team: Team;
  map: GameMap;
  blocked: string | null;
  expired: boolean;
}

export function createMoveShootInput(
  context: () => InputContext | null,
  change: (reason?: string) => void,
  send: (action: Extract<Action, { type: 'moveShoot' }>) => void,
) {
  // undefined：未開啟。null：等待選落腳點。
  let move: Direction | null | undefined;
  const directionTo = (from: Position, to: Position) => DIRECTIONS.find(d => samePosition(step(from, d), to));
  const clear = () => { move = undefined; };
  const cancel = (reason?: string) => { clear(); change(reason); };

  function select(direction: Direction, state: InputContext): boolean {
    const point = step(state.position, direction);
    if (!isInsideBoard(point, state.map) || isWall(point, state.map) || isEnemySpawn(point, state.team, state.map)) return false;
    move = direction;
    change();
    return true;
  }

  function usable(state: InputContext | null): state is InputContext {
    if (!state || state.expired) {
      if (move !== undefined) cancel();
      return false;
    }
    if (state.blocked) {
      cancel(state.blocked);
      return false;
    }
    return true;
  }

  function fire(shootDirection: Direction): void {
    if (!move) return;
    const action = { type: 'moveShoot', moveDirection: move, shootDirection } as const;
    clear();
    send(action);
  }

  function toggle(): void {
    if (move !== undefined) { cancel(); return; }
    if (!usable(context())) return;
    move = null;
    change();
  }

  return {
    get active() { return move !== undefined; },
    get landing() {
      const state = context();
      return move && state && !state.blocked && !state.expired ? step(state.position, move) : null;
    },
    clear,
    toggle,
    key(key: string, shift: boolean): boolean {
      if (key === 'Escape' && move !== undefined) { cancel(); return true; }
      const state = context();
      if (key === 'x' && state) { toggle(); return true; }
      const walking = KEY_MOVES[key];
      const aiming = KEY_SHOTS[key];
      if (move === undefined && !(state && shift && walking)) return false;
      if (!walking && !aiming) return false;
      if (!usable(state)) return true;
      if (walking) {
        if (!select(walking, state) && move === undefined) {
          move = null;
          change();
        }
      }
      else if (aiming && move) fire(aiming);
      else if (aiming) select(aiming, state);
      return true;
    },
    click(position: Position): boolean {
      if (move === undefined) return false;
      const state = context();
      if (!usable(state)) return true;
      const direction = directionTo(move ? step(state.position, move) : state.position, position);
      if (direction && isInsideBoard(position, state.map)) {
        if (move) fire(direction);
        else select(direction, state);
      }
      return true;
    },
    rightClick(position: Position): boolean {
      const state = context();
      if (!state || state.blocked || state.expired) return false;
      const direction = directionTo(state.position, position);
      return !!direction && select(direction, state);
    },
  };
}
