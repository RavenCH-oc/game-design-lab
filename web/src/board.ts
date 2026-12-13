// 畫場地，以及射擊的線、被打中的閃光。
// 這裡只負責「畫出來」：規則結算都在伺服器（呼叫遊戲核心），網頁不重算結果。
// v0.6：場地的大小、重生點、牆壁都照伺服器送來的場面裡的地圖畫，不從設定檔讀。

import {
  CTF_CONFIG,
  isEnemySpawn,
  isInsideBoard,
  isWall,
  isScoringCell,
  samePosition,
  shootRangeOf,
  step,
  type Direction,
  type Position,
} from '../../games/ctf/core/index.ts';
import type { GameEvent, GameMap, PublicGameState, RulesId } from '../../games/ctf/playtest/rules.ts';
import { flagRerollRoundsLeft } from './flagReroll.ts';
import { shotCells, throwChoices } from './aim.ts';
import { DIRECTION_TEXT } from './describe.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';
const config = CTF_CONFIG;

export type Highlight = 'move' | 'shoot' | 'throw' | null;

export interface BoardRenderInput {
  game: PublicGameState;
  myId: string;
  highlight: Highlight;
  rules: RulesId;
  shootRange: number;
  compound?: { from: Position; targets: Position[] };
  /** 剛被打中、要閃一下的角色 */
  flashIds: Set<string>;
}

export interface BoardView {
  render(input: BoardRenderInput): void;
  /** 畫出這回合的射擊線；previous 是結算前的場面 */
  drawShots(previous: PublicGameState, events: GameEvent[]): void;
  clearShots(): void;
}

export function createBoard(
  boardElement: HTMLElement,
  shotLayer: SVGSVGElement,
  onCellClick: (position: Position) => void,
  onCellContext: (position: Position) => boolean,
): BoardView {
  let cells: HTMLElement[][] = [];
  let gridSize = '';
  let shotTimer: ReturnType<typeof setTimeout> | undefined;
  let flagTimer: ReturnType<typeof setTimeout> | undefined;

  /** 地圖大小和現在的格子數不一樣時，重新建立格子（每一場的地圖可能不同） */
  function ensureGrid(map: GameMap): void {
    const size = `${map.width}x${map.height}`;
    if (size === gridSize) return;
    gridSize = size;
    boardElement.replaceChildren();
    boardElement.style.gridTemplateColumns = `repeat(${map.width}, 1fr)`;
    boardElement.style.gridTemplateRows = `repeat(${map.height}, 1fr)`;
    shotLayer.setAttribute('viewBox', `0 0 ${map.width} ${map.height}`);
    cells = [];
    for (let y = 0; y < map.height; y++) {
      const row: HTMLElement[] = [];
      for (let x = 0; x < map.width; x++) {
        const cell = document.createElement('div');
        cell.className = 'cell';
        cell.dataset.x = String(x);
        cell.dataset.y = String(y);
        cell.setAttribute('role', 'button');
        cell.setAttribute('aria-label', `格子 (${x}, ${y})`);
        cell.addEventListener('click', event => {
          if (event.button === 0 && event.detail <= 1) onCellClick({ x, y });
        });
        cell.addEventListener('contextmenu', event => {
          if (event.button === 2 && onCellContext({ x, y })) event.preventDefault();
        });
        cell.addEventListener('keydown', (event) => {
          if (cell.tabIndex === 0 && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat) onCellClick({ x, y });
          }
        });
        boardElement.appendChild(cell);
        row.push(cell);
      }
      cells.push(row);
    }
  }

  function render(input: BoardRenderInput): void {
    const { game, myId } = input;
    const map = game.map;
    ensureGrid(map);
    const me = game.characters.find((character) => character.id === myId);
    const myPosition = me?.position ?? null;
    const moveTargets = input.highlight === 'move' && me && myPosition ? neighbours(myPosition, me.team, map) : [];
    // v0.7：可射擊的格子照自己現在的射程畫
    const rerollLeft = flagRerollRoundsLeft(game);
    const shotConfig = { ...config, shootRange: input.shootRange };
    const carrier = [game.flag,game.second?.flag].some(f=>f?.status==='carried'&&f.carrierId===myId);
    const shootTargets = input.highlight === 'shoot' && me && myPosition && !me.overheated && !me.moveShootCooling && !carrier
      ? shotCells(myPosition, map, shootRangeOf(me, shotConfig), input.rules) : [];

    const landings = input.highlight === 'throw' && carrier && myPosition ? throwChoices(game, myPosition) : [];
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const position = { x, y };
        const cell = cells[y]![x]!;
        const classes = ['cell'];
        if (isWall(position, map)) classes.push('wall');
        const breakable = map.breakable?.some(p => samePosition(position, p));
        if (breakable) classes.push('breakable-wall');
        if (samePosition(position, map.spawnPoints.A)) classes.push('spawn-a');
        else if (isScoringCell(position, 'A', map, config)) classes.push('score-a'); // v0.8：得分格塗淡藍（重生點維持原樣）
        if (samePosition(position, map.spawnPoints.B)) classes.push('spawn-b');
        else if (isScoringCell(position, 'B', map, config)) classes.push('score-b'); // v0.8：得分格塗淡紅
        const movable = moveTargets.some((target) => samePosition(target, position));
        const shootable = (input.compound?.targets ?? shootTargets).some((target) => samePosition(target, position));
        if (movable) classes.push('can-move');
        if (shootable) classes.push('can-shoot');
        if (input.compound?.from && samePosition(input.compound.from, position)) classes.push('compound-origin');
        const landing = landings.find(target => samePosition(target.cell, position));
        if (landing) classes.push('can-throw');
        const description = landing ? `往${DIRECTION_TEXT[landing.direction]}投 ${landing.distance} 格`
          : breakable ? '可破壞裂牆' : '';
        cell.title = description;
        cell.tabIndex = movable || shootable || landing ? 0 : -1;
        cell.setAttribute('aria-label', `格子 (${x}, ${y})${description ? ' · ' + description : ''}`);
        cell.className = classes.join(' ');
        cell.replaceChildren();
        if (landing) cell.appendChild(label(String(landing.distance), 'throw-distance'));

        if (samePosition(position, map.spawnPoints.A)) cell.appendChild(label('A', 'spawn-label'));
        if (samePosition(position, map.spawnPoints.B)) cell.appendChild(label('B', 'spawn-label'));

        const character = game.characters.find((candidate) => candidate.position && samePosition(candidate.position, position));
        if (character) {
          const piece = document.createElement('div');
          piece.className = `piece team-${character.team.toLowerCase()}`;
          if (character.id === myId) piece.classList.add('me');
          if (character.invulnerableRoundsLeft > 0) piece.classList.add('invulnerable');
          if (input.flashIds.has(character.id)) piece.classList.add('hit');
          piece.appendChild(label(character.id === myId ? '你' : '敵', ''));
          piece.appendChild(hpBar(character.hp));
          // v0.7：射程比射擊距離短時顯示「射程 N」；過熱時角色上有記號和「過熱」字樣
          const range = shootRangeOf(character, shotConfig);
          if (character.moveShootCooling) piece.appendChild(label('冷卻', 'range-label'));
          else if (range < shotConfig.shootRange && !character.overheated) piece.appendChild(label(`直射${range}`, 'range-label'));
          if (character.overheated) {
            piece.classList.add('overheated');
            piece.appendChild(label('過熱', 'overheat-label'));
          }
          if (!game.second && game.flag.status === 'carried' && game.flag.carrierId === character.id) {
            piece.appendChild(label('🚩', 'carried-flag'));
          }
          cell.appendChild(piece);
        } else if (!game.second && game.flag.status === 'onGround' && samePosition(game.flag.position, position)) {
          cell.appendChild(label('🚩', 'flag'));
        }
        // v0.8：旗子在地上、5 回合以內要重抽時，旗子那一格直接顯示剩餘回合數（閃爍的小圓牌；有人站在上面也顯示）
        if(game.second){
          for(const {flag:f,flagId} of [game,game.second]){
            const here=f.status==='carried'?character?.id===f.carrierId:
              f.status==='onGround'?samePosition(f.position,position):
              f.status==='announced'&&samePosition(f.nextPosition,position);
            if(!here) continue;
            const symbol=flagId==='F1'?'α':'β';
            const badge=label(symbol+(f.status==='announced'?'·'+f.roundsLeft:f.status==='carried'?'↑':''),'dual '+flagId);
            badge.title=symbol+(f.status==='announced'?' 預告':f.status==='carried'?' 持有':' 地面');
            cell.setAttribute("aria-label",cell.getAttribute("aria-label")+" · "+badge.title);
            cell.appendChild(badge);
          }
        }
        if (!game.second && rerollLeft !== null && game.flag.status === 'onGround' && samePosition(game.flag.position, position)) {
          const badge = label(String(rerollLeft), 'reroll-badge');
          badge.title = `旗子 ${rerollLeft} 回合後換位置`;
          cell.appendChild(badge);
        }
        // v0.5：預告階段，在預告的格子上顯示淡淡的旗子和剩餘回合數（隱藏階段場地上什麼都沒有）
        if (!game.second && game.flag.status === 'announced' && samePosition(game.flag.nextPosition, position)) {
          const preview = document.createElement('div');
          preview.className = 'flag-preview';
          preview.title = `旗子 ${game.flag.roundsLeft} 回合後出現在這裡`;
          preview.appendChild(label('🚩', 'flag'));
          preview.appendChild(label(String(game.flag.roundsLeft), 'flag-preview-rounds'));
          cell.appendChild(preview);
        }
      }
    }
  }

  function clearShots(): void {
    clearTimeout(shotTimer);
    clearTimeout(flagTimer);
    boardElement.classList.remove('flag-in-flight');
    shotLayer.replaceChildren();
  }

  function drawShots(previous: PublicGameState, events: GameEvent[]): void {
    clearShots();
    for (const event of events) {
      if (event.type === 'flagThrown') {
        drawThrow(event);
        continue;
      }
      if (event.type === 'wallDestroyed') {
        const burst = document.createElementNS(SVG_NS, 'g');
        burst.setAttribute('class', 'wall-burst');
        burst.setAttribute('transform', `translate(${event.position.x + 0.5} ${event.position.y + 0.5})`);
        for (const [dx, dy] of [[-.39, -.35], [.35, -.3], [-.32, .24], [.4, .29]] as const) {
          const chip = document.createElementNS(SVG_NS, 'circle');
          chip.setAttribute('cx', String(dx));
          chip.setAttribute('cy', String(dy));
          chip.setAttribute('r', '.1');
          burst.appendChild(chip);
        }
        shotLayer.appendChild(burst);
        continue;
      }
      if (event.type !== 'shot') continue;
      const shooter = previous.characters.find((character) => character.id === event.shooterId);
      // v0.4：射擊在移動之後判定，子彈停在哪一格由遊戲核心算好放在事件裡
      const end = event.endPosition;
      const line = document.createElementNS(SVG_NS, 'line');
      line.setAttribute('x1', String(event.from.x + 0.5));
      line.setAttribute('y1', String(event.from.y + 0.5));
      line.setAttribute('x2', String(end.x + 0.5));
      line.setAttribute('y2', String(end.y + 0.5));
      line.setAttribute('stroke', shooter?.team === 'A' ? '#1d4ed8' : '#b91c1c');
      shotLayer.appendChild(line);
    }
    if (shotLayer.childElementCount) shotTimer = setTimeout(clearShots, 450);
  }

  function drawThrow(event: Extract<GameEvent, { type: 'flagThrown' }>): void {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const { from, position } = event;
    const flag = document.createElementNS(SVG_NS, 'text');
    flag.setAttribute('class', 'flying-flag');
    flag.setAttribute('text-anchor', 'middle');
    flag.setAttribute('dominant-baseline', 'central');
    flag.textContent = '🚩';
    const motion = document.createElementNS(SVG_NS, 'animateMotion');
    motion.setAttribute('dur', '0.32s');
    motion.setAttribute('fill', 'freeze');
    motion.setAttribute('path', `M ${from.x + .5} ${from.y + .5} Q ${(from.x + position.x + 1) / 2} ${(from.y + position.y + 1) / 2 - .8} ${position.x + .5} ${position.y + .5}`);
    flag.appendChild(motion);
    boardElement.classList.add('flag-in-flight');
    shotLayer.appendChild(flag);
    flagTimer = setTimeout(() => {
      flag.remove();
      boardElement.classList.remove('flag-in-flight');
    }, 320);
  }

  return { render, drawShots, clearShots };
}

function label(text: string, className: string): HTMLElement {
  const span = document.createElement('span');
  span.textContent = text;
  if (className) span.className = className;
  return span;
}

function hpBar(hp: number): HTMLElement {
  const bar = document.createElement('div');
  bar.className = 'hp';
  bar.title = `生命值 ${hp}`;
  for (let index = 0; index < config.maxHp; index++) {
    const pip = document.createElement('span');
    if (index >= hp) pip.className = 'empty';
    bar.appendChild(pip);
  }
  return bar;
}

const DIRECTIONS: Direction[] = ['up', 'down', 'left', 'right'];

/** 可以點的移動目標（只是提示；能不能走由伺服器結算決定） */
function neighbours(position: Position, team: 'A' | 'B', map: GameMap): Position[] {
  return DIRECTIONS.map((direction) => step(position, direction)).filter(
    (target) => isInsideBoard(target, map) && !isWall(target, map) && !isEnemySpawn(target, team, map),
  );
}


/** 點到的格子在自己的哪個方向（同一行或同一列才算） */
export function directionTowards(from: Position, to: Position): Direction | null {
  if (samePosition(from, to)) return null;
  if (from.x === to.x) return to.y < from.y ? 'up' : 'down';
  if (from.y === to.y) return to.x < from.x ? 'left' : 'right';
  return null;
}
