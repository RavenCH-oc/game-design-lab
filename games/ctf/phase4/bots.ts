import { createGeometry, type Geometry } from '../playtest/dist/eight/bots/codex/geometry.ts';
import { createBot as createLegacyBot } from '../playtest/dist/eight/bots/index.ts';
import { createRoundRandom, deriveAiSeed } from '../playtest/dist/eight/bots/botRandom.ts';
import {
  canShoot, DIRECTIONS, flagCandidateCells, isScoringCell, otherTeam, phase4Config,
  resolveRound, samePosition, scoringCells, SHOT_DIRECTIONS, shootRangeOf, step,
  type Action, type CardinalDirection, type Character, type CharacterView, type CtfConfig,
  type GameState, type Phase4Rules, type Position, type PublicGameState,
} from './engine.ts';

export type Strategy = 'codex' | 'attacker';
export interface DecisionCost {
  ownCandidates: number;
  opponentCandidates: number;
  rootActions: number;
  rootReplies: number;
  simulations: number;
}
const STAY: Action = { type: 'stay' };

export function legalActions(
  state: PublicGameState, who: Character, config: CtfConfig, geo: Geometry,
): Action[] {
  if (!who.position || state.result) return [STAY];
  const order = who.team === 'A' ? [0, 1, 2, 3] : [0, 1, 3, 2];
  const moves = order.filter(d => geo.canMove(who.position!, d, who.team)).map(d => DIRECTIONS[d]!);
  const actions: Action[] = [STAY, ...moves.map(direction => ({ type: 'move', direction }) as const)];
  if (state.flag.status === 'carried' && state.flag.carrierId === who.id) actions.push({ type: 'dropFlag' });
  if (!canShoot(state, who)) return actions;
  actions.push(...SHOT_DIRECTIONS.map(direction => ({ type: 'shoot', direction }) as const));
  if (config.moveShoot) {
    for (const moveDirection of moves) {
      for (const shootDirection of DIRECTIONS) actions.push({ type: 'moveShoot', moveDirection, shootDirection });
    }
  }
  return actions;
}

function positionChoices(who: Character, geo: Geometry): Position[] {
  if (!who.position) return [];
  return [who.position, ...DIRECTIONS.flatMap((d, i) => geo.canMove(who.position!, i, who.team)
    ? [step(who.position!, d)] : [])];
}

// 保留有機會打中的射擊。無人可能到達射線的複合動作可由同向純移動涵蓋。
export function prune(actions: Action[], state: PublicGameState, who: Character, rival: Character, geo: Geometry, config: CtfConfig) {
  const positions = rival.invulnerableRoundsLeft ? [] : positionChoices(rival, geo);
  const origin = who.position;
  return actions.filter(action => {
    if (action.type === 'moveShoot' && origin) {
      const from = step(origin, action.moveDirection);
      const to = step(from, action.shootDirection);
      const picksUp = state.flag.status === 'onGround' && samePosition(from, state.flag.position);
      return !picksUp && geo.next[geo.key(from)]![DIRECTIONS.indexOf(action.shootDirection)]! >= 0 &&
        positions.some(p => samePosition(p, to));
    }
    if (action.type === 'shoot' && origin) {
      const rays = geo.shotsFor(shootRangeOf(who, config))[geo.key(origin)]!;
      return positions.some(p => rays[geo.key(p)] === SHOT_DIRECTIONS.indexOf(action.direction));
    }
    return true;
  });
}

export function safeEscape(
  from: Position, to: Position, carrier: Character, guard: Character, state: PublicGameState,
  geo: Geometry, config: CtfConfig,
): boolean {
  if (!guard.position) return true;
  if (samePosition(to, guard.position)) return false;
  if (isScoringCell(to, carrier.team, state.map, config) || carrier.invulnerableRoundsLeft) return true;
  if (!canShoot(state, guard)) return true;
  const rays = geo.shotsFor(shootRangeOf(guard, config))[geo.key(guard.position)]!;
  if (rays[geo.key(to)]! >= 0) return false;
  if (!config.moveShoot) return true;
  return !DIRECTIONS.some((d, i) => {
    if (!geo.canMove(guard.position!, i, guard.team)) return false;
    const landing = step(guard.position!, d);
    if (samePosition(landing, from) && samePosition(to, guard.position!)) return false;
    return Math.abs(landing.x - to.x) + Math.abs(landing.y - to.y) === 1;
  });
}

function fingerprint(state: PublicGameState): string {
  return JSON.stringify([state.characters.map(c => [c.position, c.hp, c.respawnCountdown]),
    state.flag, state.scores, state.knockdowns]);
}

export function createPhase4Bot(
  variant: Phase4Rules, strategy: Strategy, seed: number, selfId: string,
  { forbidMoveShoot = false, observe, config = phase4Config(variant) }:
    { forbidMoveShoot?: boolean; observe?: (cost: DecisionCost) => void; config?: CtfConfig } = {},
) {
  if (variant === 'G') return createLegacyBot(strategy, seed, selfId, config);
  const aiSeed = deriveAiSeed(seed, selfId);
  let geo: Geometry;
  let goals: Record<'A' | 'B', Position[]>;
  const visits = new Map<string, number>();
  let previousOpponent: Position | null = null;
  let stationaryStreak = 0;
  const attacker = strategy === 'attacker';
  return ({ state, selfId }: CharacterView): Action => {
    const self = state.characters.find(c => c.id === selfId)!;
    const opponent = state.characters.find(c => c.id !== selfId)!;
    if (!self.position || state.result) return STAY;
    stationaryStreak = previousOpponent && opponent.position && samePosition(previousOpponent, opponent.position)
      ? Math.min(5, stationaryStreak + 1) : 0;
    previousOpponent = opponent.position;
    geo ??= createGeometry(state.map, config.shootRange);
    goals ??= { A: scoringCells('A', state.map, config), B: scoringCells('B', state.map, config) };
    const signature = fingerprint(state);
    visits.set(signature, (visits.get(signature) ?? 0) + 1);
    const random = createRoundRandom(aiSeed, state.round, selfId);
    const cost: DecisionCost = { ownCandidates: 0, opponentCandidates: 0, rootActions: 0, rootReplies: 0, simulations: 0 };
    const home = (c: Character, p: Position) => Math.min(...goals[c.team].map(g => geo.distance(p, g, c.team)));
    const team = self.team;
    const rivalTeam = otherTeam(team);

    function evaluate(node: PublicGameState): number {
      if (node.result) return node.result.winner === null ? 0 : node.result.winner === team ? 10000 : -10000;
      const me = node.characters.find(c => c.id === selfId)!;
      const enemy = node.characters.find(c => c.id === opponent.id)!;
      const health = (c: Character) => c.position
        ? (attacker ? 14 : 10) * c.hp + 3 * c.invulnerableRoundsLeft -
          1.4 * Number(Boolean(c.moveShootCooling)) - 0.8 * Number(c.overheated) - 0.5 * Math.min(3, c.stationaryShots)
        : -14 - 2 * c.respawnCountdown;
      let value = 220 * (node.scores[team] - node.scores[rivalTeam]) +
        22 * (node.knockdowns[team] - node.knockdowns[rivalTeam]) + 1.2 * health(me) - health(enemy);
      const distance = (c: Character, goal: Position) => geo.distance(c.position ?? node.map.spawnPoints[c.team], goal, c.team) + c.respawnCountdown;
      const flag = node.flag;
      if (flag.status === 'carried') {
        const carrier = flag.carrierId === selfId ? me : enemy;
        const guard = carrier === me ? enemy : me;
        const sign = carrier === me ? 1 : -1;
        const pos = carrier.position!;
        const steps = home(carrier, pos);
        const escape = positionChoices(carrier, geo).slice(1)
          .filter(p => home(carrier, p) <= steps && safeEscape(pos, p, carrier, guard, node, geo, config));
        value += sign * (53 - 5 * steps + Math.min(10, distance(guard, pos)) * 1.5 +
          (escape.some(p => home(carrier, p) < steps) ? 5 : escape.length ? -1 : -7));
      } else if (flag.status === 'onGround' || flag.status === 'announced') {
        const goal = flag.status === 'onGround' ? flag.position : flag.nextPosition;
        const approach = (c: Character) => {
          const d = distance(c, goal);
          return !d && flag.status === 'onGround' ? 2 : d;
        };
        value += 3 * (approach(enemy) - approach(me));
      } else {
        const cells = flagCandidateCells(node.map);
        value += cells.reduce((sum, p) => sum + distance(enemy, p) - distance(me, p), 0) / cells.length;
      }
      return value - Math.min(18, (visits.get(fingerprint(node)) ?? 0) * 2.5);
    }

    function simulate(node: PublicGameState, action: Action, reply: Action): PublicGameState {
      cost.simulations++;
      const input: GameState = { ...node, seed: 0, rngState: 0 };
      const { state: next, events } = resolveRound(input, { [selfId]: action, [opponent.id]: reply }, config);
      // 推演若跨越私有抽樣，遮蔽其結果。下一層繼續以候選旗點作估值。
      if (events.some(e => e.type === 'flagAnnounced' || e.type === 'flagRerolled' || e.type === 'scored') &&
          node.flag.status !== 'announced') {
        next.flag = { status: 'hidden', roundsLeft: Math.max(1, config.flagHiddenRounds) };
        next.lastFlagSpawn = node.lastFlagSpawn;
      }
      return next;
    }

    function candidates(node: PublicGameState, own: Character, rival: Character, control: boolean) {
      const legal = legalActions(node, own, config, geo);
      const filtered = control && forbidMoveShoot ? legal.filter(a => a.type !== 'moveShoot') : legal;
      return { size: legal.length, actions: prune(filtered, node, own, rival, geo, config) };
    }

    function replyWeights(node: PublicGameState, who: Character, rival: Character, replies: Action[]) {
      if (!who.position) return [1];
      const flag = node.flag;
      const target = flag.status === 'onGround' ? flag.position : flag.status === 'announced' ? flag.nextPosition :
        rival.position ?? node.map.spawnPoints[rival.team];
      const holding = flag.status === 'carried' && flag.carrierId === who.id;
      const distance = (p: Position) => holding ? home(who, p) : geo.distance(p, target, who.team);
      const before = distance(who.position);
      const families = new Map<string, number>();
      const family = (action: Action) => action.type === 'moveShoot' ? action.moveDirection :
        action.type === 'move' ? action.direction : 'stationary';
      for (const action of replies) {
        const key = family(action);
        families.set(key, (families.get(key) ?? 0) + 1);
      }
      const weights = replies.map(action => {
        const count = families.get(family(action))!;
        if (action.type === 'shoot') return (2 + stationaryStreak * 0.45) / count;
        const direction: CardinalDirection | undefined = action.type === 'moveShoot' ? action.moveDirection :
          action.type === 'move' ? DIRECTIONS.find(d => d === action.direction) : undefined;
        if (!direction) return action.type === 'dropFlag' ? 0.25 : 1;
        const gain = before - distance(step(who.position!, direction));
        return Math.max(0.5, 1.5 + gain) * (action.type === 'moveShoot' ? 0.9 : 1) / count;
      });
      const total = weights.reduce((a, b) => a + b, 0);
      return weights.map(w => w / total);
    }

    const utility = (values: number[], weights: number[]) => {
      const safety = attacker ? 0.1 : 0.25;
      return (1 - safety) * values.reduce((sum, v, i) => sum + v * weights[i]!, 0) + safety * Math.min(...values);
    };
    const mine = candidates(state, self, opponent, true);
    const theirs = candidates(state, opponent, self, false);
    const weights = replyWeights(state, opponent, self, theirs.actions);
    Object.assign(cost, { ownCandidates: mine.size, opponentCandidates: theirs.size,
      rootActions: mine.actions.length, rootReplies: theirs.actions.length });
    const rows = mine.actions.map(action => {
      const nodes = theirs.actions.map(reply => simulate(state, action, reply));
      const values = nodes.map(evaluate);
      return { action, nodes, values, value: utility(values, weights), tie: random() * 0.12 };
    }).sort((a, b) => b.value + b.tie - a.value - a.tie);

    const finalists = rows.slice(0, attacker ? 2 : 3);
    for (const row of finalists) {
      const worst = row.values.indexOf(Math.min(...row.values));
      const likely = weights.indexOf(Math.max(...weights));
      for (const index of new Set([worst, likely])) {
        const node = row.nodes[index]!;
        if (node.result) continue;
        const me = node.characters.find(c => c.id === selfId)!;
        const enemy = node.characters.find(c => c.id === opponent.id)!;
        const nextMine = candidates(node, me, enemy, true).actions;
        const nextTheirs = candidates(node, enemy, me, false).actions;
        const nextWeights = replyWeights(node, enemy, me, nextTheirs);
        const future = Math.max(...nextMine.map(action =>
          utility(nextTheirs.map(reply => evaluate(simulate(node, action, reply))), nextWeights)));
        row.values[index] = 0.45 * row.values[index]! + 0.55 * future;
      }
      row.value = utility(row.values, weights);
    }
    finalists.sort((a, b) => b.value + b.tie - a.value - a.tie);
    observe?.(cost);
    return finalists[0]!.action;
  };
}
