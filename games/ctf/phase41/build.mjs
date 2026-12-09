import '../phase4/build.mjs';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';

// 獨立副本保留第四輪的引擎與搜尋來源。
const target = new URL('./dist/', import.meta.url);
cpSync(new URL('../phase4/dist/core/', import.meta.url), new URL('core/', target), { recursive: true });
cpSync(new URL('../phase4/bots.ts', import.meta.url), new URL('bots.ts', target));

function edit(file, from, to) {
  const path = new URL(file, target);
  const source = readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
  if (source.split(from).length !== 2) throw new Error(`Phase 4.1 來源不符：${file} ${from}`);
  writeFileSync(path, source.replace(from, to));
}

edit('core/config.ts', '  moveShoot?: boolean;', "  moveShoot?: boolean;\n  contest?: 'shortShot' | 'emptyCell' | 'groundFlag';");
edit('core/types.ts', 'export interface PublicGameState {', `export interface PublicGameState {
  /** 同格爭奪的公開優先權，由成功使用的一方轉交。 */
  collisionPriority?: Team;`);
edit('core/types.ts', "export type GameEvent =", `export type GameEvent =
  | { type: 'collisionPriorityUsed'; winner: Team; next: Team; position: Position; atFlag: boolean }`);
edit('core/state.ts', "import { isValidSeed }", "import { fnv1a, isValidSeed }");
edit('core/state.ts', '    map,\n    round: 0,', `    map,
    ...(config.contest === 'emptyCell' || config.contest === 'groundFlag'
      ? { collisionPriority: (fnv1a('phase41:priority:' + seed) & 1) === 0 ? 'A' : 'B' } : {}),
    round: 0,`);
edit('core/resolve.ts', '    if (movingShot && (!movedIds.has(shooter.id) || pickerId === shooter.id)) continue;', `    if (movingShot) {
      const afterBodyBlock = config.contest === 'shortShot' && events.some(event =>
        event.type === 'moveBlocked' && event.characterId === shooter.id &&
        (event.reason === 'sameTarget' || event.reason === 'swap' || event.reason === 'occupied'));
      if ((!movedIds.has(shooter.id) && !afterBodyBlock) || pickerId === shooter.id) continue;
    }`);
edit('core/resolve.ts', '  let changed = true;', `  // 只處理回合開始時無人占據的同一個合法目的格。
  const [first, second] = plans;
  let priorityPlan: MovePlan | undefined;
  const flag = next.flag;
  if (first && second && plans.length === 2 && next.collisionPriority &&
      samePosition(first.to, second.to) &&
      !next.characters.some(c => c.position && samePosition(c.position, first.to))) {
    const atFlag = flag.status === 'onGround' && samePosition(flag.position, first.to);
    if (config.contest === 'emptyCell' || (config.contest === 'groundFlag' && atFlag)) {
      priorityPlan = first.character.team === next.collisionPriority ? first : second;
      block(priorityPlan === first ? second : first, 'sameTarget');
    }
  }
  let changed = true;`);
edit('core/resolve.ts', '  return movedIds;', `  if (priorityPlan && movedIds.has(priorityPlan.character.id)) {
    const winner = priorityPlan.character.team;
    const position = priorityPlan.to;
    next.collisionPriority = otherTeam(winner);
    events.push({ type: 'collisionPriorityUsed', winner, next: next.collisionPriority, position,
      atFlag: flag.status === 'onGround' && samePosition(flag.position, position) });
  }
  return movedIds;`);

edit('bots.ts', "from '../playtest/dist/eight/bots/codex/geometry.ts'", "from '../../playtest/dist/eight/bots/codex/geometry.ts'");
edit('bots.ts', "import { createBot as createLegacyBot } from '../playtest/dist/eight/bots/index.ts';\n", '');
edit('bots.ts', "from '../playtest/dist/eight/bots/botRandom.ts'", "from '../../playtest/dist/eight/bots/botRandom.ts'");
edit('bots.ts', "phase4Config,", "contestConfig,");
edit('bots.ts', "type GameState, type Phase4Rules,", "type GameState, type DiagnosticRules,");
edit('bots.ts', "  resolveRound, samePosition,", "  resolveContestRound, samePosition,");
edit('bots.ts', "} from './engine.ts';", "} from '../engine.ts';");
edit('bots.ts', "export function createPhase4Bot(\n  variant: Phase4Rules,", `export interface SearchTrace {
  replies: Action[];
  weights: number[];
  rows: { action: Action; value: number; values: number[] }[];
  finalists: { action: Action; value: number }[];
}

export function createContestBot(
  variant: DiagnosticRules,`);
edit('bots.ts', 'config = phase4Config(variant)', 'config = contestConfig(variant)');
edit('bots.ts', "  if (variant === 'G') return createLegacyBot(strategy, seed, selfId, config);\n", '');
edit('bots.ts', " = resolveRound(input,", " = resolveContestRound(input,");
edit('bots.ts', "      return !picksUp && geo.next[geo.key(from)]![DIRECTIONS.indexOf(action.shootDirection)]! >= 0 &&\n        positions.some(p => samePosition(p, to));", `      const canHit = (start: Position, end: Position) =>
        geo.next[geo.key(start)]![DIRECTIONS.indexOf(action.shootDirection)]! >= 0 &&
        positions.some(p => samePosition(p, end));
      // MC1 受阻時可能從原位命中，由搜尋的核心結算裁定。
      return (!picksUp && canHit(from, to)) ||
        (config.contest === 'shortShot' && canHit(origin, step(origin, action.shootDirection)));`);
edit('bots.ts', '    state.flag, state.scores, state.knockdowns]);', '    state.flag, state.scores, state.knockdowns, state.collisionPriority]);');
edit('bots.ts', "  if (isScoringCell(to, carrier.team, state.map, config) || carrier.invulnerableRoundsLeft) return true;", `  if (config.contest === 'emptyCell' && state.collisionPriority === guard.team &&
      DIRECTIONS.some((d, i) => geo.canMove(guard.position!, i, guard.team) && samePosition(step(guard.position!, d), to))) return false;
  if (isScoringCell(to, carrier.team, state.map, config) || carrier.invulnerableRoundsLeft) return true;`);
edit('bots.ts', 'forbidMoveShoot = false, observe, config', 'forbidMoveShoot = false, observe, inspect, config');
edit('bots.ts', 'observe?: (cost: DecisionCost) => void;', 'observe?: (cost: DecisionCost) => void; inspect?: (trace: SearchTrace) => void;');
edit('bots.ts', '    const finalists = rows.slice(', `    const root = inspect ? rows.map(row => ({ action: row.action, value: row.value, values: [...row.values] })) : [];
    const finalists = rows.slice(`);
edit('bots.ts', '    observe?.(cost);', `    observe?.(cost);
    inspect?.({ replies: theirs.actions, weights, rows: root, finalists: finalists.map(({ action, value }) => ({ action, value })) });`);
