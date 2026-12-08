import { cpSync, readFileSync, writeFileSync } from 'node:fs';

// 與前幾輪相同，在獨立副本上擴充 E+P。來源變動時明確報錯。
export function preparePhase4() {
  const source = new URL('../playtest/dist/eight/core/', import.meta.url);
  const target = new URL('./dist/core/', import.meta.url);
  cpSync(source, target, { recursive: true });
  function edit(file, from, to) {
    const path = new URL(file, target);
    const content = readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
    if (content.split(from).length !== 2) throw new Error(`Phase 4 來源不符：${file} ${from}`);
    writeFileSync(path, content.replace(from, to));
  }

  edit('state.ts', '../../../../../../research/phase2/routes.ts', '../../../../../research/phase2/routes.ts');
  edit('config.ts', 'export interface CtfConfig {', 'export interface CtfConfig {\n  moveShoot?: boolean;');
  edit('types.ts', 'export interface Position', `export type CardinalDirection = 'up' | 'down' | 'left' | 'right';

export interface Position`);
  edit('types.ts', "  | { type: 'dropFlag' }", `  | { type: 'dropFlag' }
  | { type: 'moveShoot'; moveDirection: CardinalDirection; shootDirection: CardinalDirection }`);
  edit('types.ts', '  overheated: boolean;', `  overheated: boolean;
  /** M 公開冷卻。屬性缺省時視為未冷卻。 */
  moveShootCooling?: boolean;`);
  edit('types.ts', "      type: 'shot';", "      type: 'shot';\n      moveShoot?: true;");
  edit('board.ts', 'import type { Direction,', 'import type { CardinalDirection, Direction,');
  edit('board.ts', 'const DIRECTIONS: readonly Direction[]', 'const DIRECTIONS: readonly CardinalDirection[]');
  edit('board.ts', 'DIRECTIONS.includes(direction)', 'isDirection(direction)');
  edit('board.ts', 'value is Direction', 'value is CardinalDirection');
  edit('state.ts', '  const state: GameState = {', `  if (config.moveShoot) {
    for (const character of characters) character.moveShootCooling = false;
  }
  const state: GameState = {`);
  edit('resolve.ts', 'carrierIdAtStart, events);', 'carrierIdAtStart, config, events);');
  edit('resolve.ts', '  carrierIdAtStart: string | null,', '  carrierIdAtStart: string | null,\n  config: CtfConfig,');
  edit('resolve.ts', 'direction?: unknown };', 'direction?: unknown; moveDirection?: unknown; shootDirection?: unknown };');
  edit('resolve.ts', "    case 'shoot':", `    case 'moveShoot':
      if (!config.moveShoot || !isDirection(action.moveDirection) || !isDirection(action.shootDirection)) {
        return reject('無法使用這個移動射擊動作');
      }
      if (isCarrier || character.overheated || character.moveShootCooling) return reject('這回合不能移動射擊');
      return { type: 'moveShoot', moveDirection: action.moveDirection, shootDirection: action.shootDirection };
    case 'shoot':
      if (config.moveShoot && character.moveShootCooling) return reject('移動射擊冷卻，這回合不能開槍');`);
  edit('resolve.ts', "  // ── 步驟 3：撿旗 ──", "  // ── 步驟 3：撿旗 ──\n  let pickerId: string | undefined;");
  edit('resolve.ts', '    if (picker) {', '    if (picker) {\n      pickerId = picker.id;');
  edit('resolve.ts', '  const { knockedDownIds, knockdownTeams } = resolveShooting(next, chosenActions, startPositions, config, events);', `  if (config.moveShoot) {
    for (const character of next.characters) character.moveShootCooling = false;
  }
  const { knockedDownIds, knockdownTeams } =
    resolveShooting(next, chosenActions, startPositions, movedIds, pickerId, config, events);`);
  edit('resolve.ts', ' * 開槍的人這回合沒有移動，從原地開槍。', ' * 射擊從目前位置發出，移動射擊須確實移動且未撿旗。');
  edit('resolve.ts', '  startPositions: Map<string, Position>,', '  startPositions: Map<string, Position>,\n  movedIds: Set<string>,\n  pickerId: string | undefined,');
  edit('resolve.ts', `    if (action?.type !== 'shoot' || !from) continue;

    // v0.7：這一槍的射程照開槍者「回合開始時」的原地連射次數（次數在射擊做完之後才更新）
    const range = rangeInDirection(action.direction, shootRangeOf(shooter, config));`, `    if (!from || (action?.type !== 'shoot' && action?.type !== 'moveShoot')) continue;
    const movingShot = action.type === 'moveShoot';
    if (movingShot && (!movedIds.has(shooter.id) || pickerId === shooter.id)) continue;
    const direction = movingShot ? action.shootDirection : action.direction;
    // 普通射擊維持連射射程，成功發射複合射擊則開始新冷卻。
    const range = movingShot ? 1 : rangeInDirection(direction, shootRangeOf(shooter, config));
    if (movingShot) shooter.moveShootCooling = true;`);
  edit('resolve.ts', 'from, action.direction, positionsNow, range', 'from, direction, positionsNow, range');
  edit('resolve.ts', 'from, action.direction, startPositions, range', 'from, direction, startPositions, range');
  edit('resolve.ts', '      shooterId: shooter.id,\n      direction: action.direction,', `      shooterId: shooter.id,
      direction,
      ...(movingShot ? { moveShoot: true } as const : {}),`);
  edit('resolve.ts', '    target.overheated = false;', '    target.overheated = false;\n    if (config.moveShoot) target.moveShootCooling = false;');
  edit('resolve.ts', `    if (action?.type !== 'move') continue;

    const from = character.position;
    const to = step(from, action.direction);`, `    if (action?.type !== 'move' && action?.type !== 'moveShoot') continue;

    const direction = action.type === 'move' ? action.direction : action.moveDirection;
    const from = character.position;
    const to = step(from, direction);`);
  edit('resolve.ts', 'direction: action.direction, reason', 'direction, reason');
  edit('resolve.ts', 'plans.push({ character, from, to, direction: action.direction });', 'plans.push({ character, from, to, direction });');
  edit('resolve.ts', '  }\n  events.push({ type: \'resetAfterScore\'', "    if (config.moveShoot) character.moveShootCooling = false;\n  }\n  events.push({ type: 'resetAfterScore'");
}
