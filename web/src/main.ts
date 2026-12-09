// 網頁的主程式：大廳、等待、比賽、結束畫面的切換與操作。

import { CTF_CONFIG, DIRECTIONS, isEnemySpawn, isInsideBoard, isValidSeed, isWall, shootRangeOf, step,
  type Direction, type Position } from '../../games/ctf/core/index.ts';
import { DEFAULT_PLAYTEST_RULES, PLAYTEST_RULES, isRulesId, phase3Rules, rangeInDirection,
  supportsMoveShoot, supportsThrow, type Action, type GameEvent, type PublicGameState } from '../../games/ctf/playtest/rules.ts';
import { PLAYTEST_SCENARIOS, isScenarioId } from '../../games/ctf/playtest/scenarioList.ts';
import type { MatchReplay } from '../../server/replay.ts';
import { aimDirection, throwChoices } from './aim.ts';
import type { BotListItem, OpponentChoice, RoomView, ServerMessage } from '../../server/protocol.ts';
import { createBoard, directionTowards } from './board.ts';
import { flagRerollRoundsLeft } from './flagReroll.ts';
import { connect } from './connection.ts';
import { DIRECTION_TEXT, describeAction, describeEvent, describeResult } from './describe.ts';
import { clearTabToken, loadNickname, loadToken, saveNickname, saveToken } from './storage.ts';

const NICKNAME_MAX = 12;
const LOG_LIMIT = 30;

function $(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`找不到畫面元素 #${id}`);
  return element;
}

const screens = {
  lobby: $('lobby-screen'),
  waiting: $('waiting-screen'),
  game: $('game-screen'),
};

const nicknameInput = $('nickname-input') as HTMLInputElement;
const roomCodeInput = $('room-code-input') as HTMLInputElement;
const rulesInput = $('rules-input') as HTMLSelectElement;
const seedInput = $('seed-input') as HTMLInputElement;
for (const [id, rule] of Object.entries(PLAYTEST_RULES)) rulesInput.add(new Option(rule.label, id));
rulesInput.value = DEFAULT_PLAYTEST_RULES;
const scenarioInput = $('scenario-input') as HTMLSelectElement;
for (const [id, scenario] of Object.entries(PLAYTEST_SCENARIOS)) {
  scenarioInput.add(new Option('round' in scenario ? `${scenario.label} · 紅方 · 第 ${scenario.round} 回合` : `${scenario.label} · 藍方`, id));
}
const lobbyError = $('lobby-error');
const shootButton = $('shoot-button') as HTMLButtonElement;
const moveShootButton = $('move-shoot-button') as HTMLButtonElement;
const moveShootConfirm = $('move-shoot-confirm') as HTMLButtonElement;
const dropButton = $('drop-button') as HTMLButtonElement;
const throwButton = $('throw-button') as HTMLButtonElement;
const stayButton = $('stay-button') as HTMLButtonElement;
const rematchButton = $('rematch-button') as HTMLButtonElement;
const timerFill = $('timer-fill');

// ───────── 狀態 ─────────

let room: RoomView | null = null;
/** 收到 room 訊息時的時間，用來推算倒數條 */
let roomReceivedAt = 0;
/** 上一次畫面上的場面，用來畫射擊線 */
let previousGame: PublicGameState | null = null;
let shootMode = false;
let throwMode = false;
let moveShootDraft: { move: Direction | null; shot: Direction | null } | null = null;
let flashIds = new Set<string>();
let logLines: string[] = [];
let connected = false;

// ───────── 連線 ─────────

const connection = connect({
  onOpen: () => {
    connected = true;
    $('connection-banner').hidden = true;
    const saved = loadToken();
    if (saved) connection.send({ type: 'resume', token: saved.token, sameTab: saved.sameTab });
    else showScreen('lobby');
  },
  onMessage: handleServerMessage,
  onClose: () => {
    connected = false;
    $('connection-banner').hidden = false;
  },
});

function handleServerMessage(message: ServerMessage): void {
  switch (message.type) {
    case 'botList':
      renderBotChoices(message.bots);
      return;
    case 'joined':
      saveToken(message.token);
      lobbyError.hidden = true;
      return;
    case 'resumeFailed':
      if (message.reason === 'gone') saveToken(null);
      else clearTabToken();
      room = null;
      showScreen('lobby');
      return;
    case 'leftRoom':
      saveToken(null);
      room = null;
      previousGame = null;
      logLines = [];
      showScreen('lobby');
      if (message.message) showLobbyError(message.message);
      return;
    case 'error':
      if (room?.phase === 'finished') {
        const error = $('finished-error');
        error.textContent = message.message;
        error.hidden = false;
      } else if (room) setHint(message.message);
      else showLobbyError(message.message);
      return;
    case 'replay':
      downloadReplay(message.replay);
      return;
    case 'room':
      onRoomUpdate(message.room, message.events);
      return;
  }
}

function onRoomUpdate(next: RoomView, events: GameEvent[] | undefined): void {
  const before = previousGame;
  room = next;
  roomReceivedAt = performance.now();

  if (next.phase === 'countdown') {
    // 新的一場：清掉上一場的紀錄
    logLines = [];
    flashIds.clear();
    board.clearShots();
    $('finished-error').hidden = true;
    shootMode = false;
    throwMode = false;
    moveShootDraft = null;
    setHint('');
  }

  if (events && before && next.game) {
    const myId = next.yourCharacterId;
    const lines = events.map((event) => describeEvent(event, myId)).filter((line): line is string => line !== null);
    if (lines.length > 0) {
      logLines.unshift(...lines.reverse().map((line) => `第 ${next.game!.round} 回合：${line}`));
      logLines = logLines.slice(0, LOG_LIMIT);
    }
    board.drawShots(before, events);
    flashIds = new Set(events.flatMap((event) => (event.type === 'damaged' ? [event.characterId] : [])));
    setTimeout(() => {
      flashIds = new Set();
      render();
    }, 500);
    // 新的一回合：取消上一回合的瞄準
    shootMode = false;
    throwMode = false;
    moveShootDraft = null;
    setHint('');
  }
  previousGame = next.game;
  if (before?.round !== next.game?.round || next.phase !== 'playing') moveShootDraft = null;
  render();
}

// ───────── 大廳 ─────────

nicknameInput.value = loadNickname();
function updateLobbyNotes(): void {
  const rules = rulesInput.value;
  if (!isRulesId(rules)) return;
  const note = $('rules-note');
  note.hidden = !supportsThrow(rules);
  note.textContent = '實驗性投擲可能出現反覆投旗、撿回與拖延對局。';
  const botNote = $('bot-note');
  const bot = document.querySelector<HTMLInputElement>('input[name="opponent"]:checked')?.dataset.botId;
  botNote.hidden = !phase3Rules(rules) || (bot !== 'runner' && bot !== 'random');
  botNote.textContent = '此 AI 仍可遊玩，沿用原行為，沒有投擲或專門破牆的策略。';
}
rulesInput.addEventListener('change', updateLobbyNotes);
$('opponent-choices').addEventListener('change', updateLobbyNotes);
$('scenario-button').addEventListener('click', () => {
  const nickname = readNickname();
  if (!nickname) return;
  if (!connected) return showLobbyError('還沒連上伺服器，請稍等。');
  if (isScenarioId(scenarioInput.value)) connection.send({ type: 'startScenario', nickname, scenario: scenarioInput.value });
});
updateLobbyNotes();

function readNickname(): string | null {
  const nickname = nicknameInput.value.trim();
  const length = [...nickname].length;
  if (length < 1 || length > NICKNAME_MAX) {
    showLobbyError(`暱稱要 1 到 ${NICKNAME_MAX} 個字。`);
    return null;
  }
  saveNickname(nickname);
  return nickname;
}

$('create-button').addEventListener('click', () => {
  const nickname = readNickname();
  if (!nickname) return;
  if (!connected) return showLobbyError('還沒連上伺服器，請稍等。');
  const selected = document.querySelector<HTMLInputElement>('input[name="opponent"]:checked');
  const botId = selected?.dataset.botId;
  const opponent: OpponentChoice = botId ? { kind: 'ai', botId } : { kind: 'friend' };
  const rules = rulesInput.value;
  if (!isRulesId(rules)) return showLobbyError('請選擇試玩規則。');
  const seedText = seedInput.value.trim();
  const seed = seedText ? Number(seedText) : null;
  if (seed !== null && (!/^\d+$/.test(seedText) || !isValidSeed(seed))) {
    return showLobbyError('地圖種子須為 0 到 4294967295 的整數。');
  }
  connection.send({ type: 'createRoom', nickname, opponent, rules, seed });
});

/**
 * 開房的對手選單：「等朋友」之後，照 AI 登記表的順序列出伺服器送來的 AI（docs/web-v1.md 第 3 節）。
 * 網頁不另外寫死 AI 清單。重新連線時會再收到一次，保留原本選的那一個。
 */
function renderBotChoices(bots: BotListItem[]): void {
  const group = $('opponent-choices');
  const previous = document.querySelector<HTMLInputElement>('input[name="opponent"]:checked')?.dataset.botId;
  group.querySelectorAll('label[data-bot-choice]').forEach((label) => label.remove());
  for (const bot of bots) {
    const label = document.createElement('label');
    label.dataset.botChoice = 'true';
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'opponent';
    input.value = `ai:${bot.id}`;
    input.dataset.botId = bot.id;
    if (bot.id === previous) input.checked = true;
    label.append(input, ` AI：${bot.name}`);
    group.appendChild(label);
  }
  const friend = document.querySelector<HTMLInputElement>('input[name="opponent"][value="friend"]');
  if (friend && !document.querySelector('input[name="opponent"]:checked')) friend.checked = true;
  updateLobbyNotes();
}

$('join-button').addEventListener('click', joinRoom);
roomCodeInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') joinRoom();
});
roomCodeInput.addEventListener('input', () => {
  roomCodeInput.value = roomCodeInput.value.toUpperCase();
});

function joinRoom(): void {
  const nickname = readNickname();
  if (!nickname) return;
  const code = roomCodeInput.value.trim().toUpperCase();
  if (code.length !== 4) return showLobbyError('房號是 4 個英文字母。');
  if (!connected) return showLobbyError('還沒連上伺服器，請稍等。');
  connection.send({ type: 'joinRoom', nickname, roomCode: code });
}

function showLobbyError(message: string): void {
  lobbyError.textContent = message;
  lobbyError.hidden = false;
}

$('cancel-waiting-button').addEventListener('click', () => connection.send({ type: 'leaveRoom' }));

// ───────── 比賽中的操作 ─────────

const board = createBoard($('board'), $('shot-layer') as unknown as SVGSVGElement, onCellClick);

function myCharacter() {
  if (!room?.game) return null;
  return room.game.characters.find((character) => character.id === room!.yourCharacterId) ?? null;
}

function amCarrier(): boolean {
  return room?.game?.flag.status === 'carried' && room.game.flag.carrierId === room.yourCharacterId;
}

/** 現在不能射擊的原因（拿著旗子、v0.7：過熱）；可以射擊時回傳 null */
function shootBlockReason(): string | null {
  if (amCarrier()) return '拿著旗子時不能射擊';
  if (myCharacter()?.overheated) return '過熱，這回合不能開槍';
  if (myCharacter()?.moveShootCooling) return '冷卻，這回合不能開槍';
  return null;
}

/** 現在可以送動作嗎（比賽中、自己在場上） */
function canAct(): boolean {
  return room?.phase === 'playing' && Boolean(myCharacter()?.position);
}

function sendAction(action: Action): void {
  if (!room?.game || !canAct()) return;
  connection.send({ type: 'action', round: room.game.round + 1, action });
  shootMode = false;
  throwMode = false;
  moveShootDraft = null;
  setHint('');
  render();
}

function onCellClick(position: Position): void {
  const me = myCharacter();
  if (!room?.game || !canAct() || !me?.position) return;
  if (moveShootDraft) {
    const from = moveShootDraft.move ? step(me.position, moveShootDraft.move) : me.position;
    if (Math.abs(from.x - position.x) + Math.abs(from.y - position.y) !== 1) return;
    const direction = directionTowards(from, position);
    if (!direction) return;
    if (!moveShootDraft.move) chooseCompoundMove(direction);
    else {
      moveShootDraft.shot = direction;
      render();
    }
    return;
  }
  if (throwMode) {
    const landing = throwChoices(room.game, me.position).find(({ cell }) => cell.x === position.x && cell.y === position.y);
    if (landing && amCarrier()) sendAction({ type: 'throwFlag', direction: landing.direction });
    return;
  }
  if (shootMode) {
    const direction = aimDirection(me.position, position, room.rules);
    if (direction && !shootBlockReason()) sendAction({ type: 'shoot', direction });
    return;
  }
  const direction = directionTowards(me.position, position);
  if (!direction) return;
  const isNeighbour = Math.abs(me.position.x - position.x) + Math.abs(me.position.y - position.y) === 1;
  if (isNeighbour) sendAction({ type: 'move', direction });
}

shootButton.addEventListener('click', () => {
  if (!room || !canAct()) return;
  const blocked = shootBlockReason();
  if (blocked) return setHint(`${blocked}。`);
  shootMode = !shootMode;
  moveShootDraft = null;
  setHint('');
  render();
});

throwButton.addEventListener('click', () => {
  if (throwButton.disabled || !canAct()) return;
  throwMode = !throwMode;
  shootMode = false;
  moveShootDraft = null;
  setHint('');
  render();
});
$('stop-scenario-button').addEventListener('click', () => connection.send({ type: 'stopScenario' }));

dropButton.addEventListener('click', () => {
  if (amCarrier()) sendAction({ type: 'dropFlag' });
});

stayButton.addEventListener('click', () => sendAction({ type: 'stay' }));

const KEY_MOVES: Record<string, Direction> = { w: 'up', a: 'left', s: 'down', d: 'right' };
const KEY_SHOTS: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

function chooseCompoundMove(direction: Direction): void {
  const me = myCharacter();
  const map = room?.game?.map;
  if (!moveShootDraft || !map || !me?.position) return;
  const target = step(me.position, direction);
  if (!isInsideBoard(target, map) || isWall(target, map) || isEnemySpawn(target, me.team, map)) return;
  moveShootDraft = { move: direction, shot: null };
  render();
}

function toggleCompound(): void {
  if (!room || !supportsMoveShoot(room.rules) || !canAct() || shootBlockReason()) return;
  shootMode = false;
  throwMode = false;
  moveShootDraft = moveShootDraft ? null : { move: null, shot: null };
  setHint('');
  render();
}

function confirmCompound(): void {
  if (moveShootDraft?.move && moveShootDraft.shot && !shootBlockReason() && room && supportsMoveShoot(room.rules)) {
    sendAction({ type: 'moveShoot', moveDirection: moveShootDraft.move, shootDirection: moveShootDraft.shot });
  }
}

moveShootButton.addEventListener('click', toggleCompound);
moveShootConfirm.addEventListener('click', confirmCompound);

document.addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
  if (!canAct()) return;
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;

  if (key === 'Escape' && (throwMode || shootMode || moveShootDraft)) {
    throwMode = false;
    shootMode = false;
    moveShootDraft = null;
    setHint('');
    render();
    return;
  }

  const moveDirection = KEY_MOVES[key];
  const shotDirection = KEY_SHOTS[key];
  if (key === 'x' && room && supportsMoveShoot(room.rules)) {
    toggleCompound();
    return;
  }
  if (moveShootDraft) {
    if (moveDirection) chooseCompoundMove(moveDirection);
    else if (shotDirection) {
      event.preventDefault();
      if (!moveShootDraft.move) chooseCompoundMove(shotDirection);
      else {
        moveShootDraft.shot = shotDirection;
        render();
      }
    } else if (key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      confirmCompound();
    }
    return;
  }
  if (moveDirection) {
    sendAction({ type: 'move', direction: moveDirection });
  } else if (shotDirection) {
    event.preventDefault();
    const blocked = shootBlockReason();
    if (blocked) setHint(`${blocked}。`);
    else sendAction({ type: 'shoot', direction: shotDirection });
  } else if (key === 'f') {
    if (amCarrier()) sendAction({ type: 'dropFlag' });
    else setHint('沒有拿旗子，不能放下。');
  } else if (key === ' ') {
    event.preventDefault();
    sendAction({ type: 'stay' });
  }
});

/** v0.7：旗子在地上、再 5 回合以內就要重抽時，場地上方顯示「旗子 N 回合後換位置」（v0.8 起場地裡的旗子那一格也有數字） */
function flagRerollText(game: PublicGameState): string {
  const left = flagRerollRoundsLeft(game);
  return left === null ? '' : `旗子 ${left} 回合後換位置`;
}

function setHint(text: string): void {
  $('control-hint').textContent = text;
}

// ───────── 結束畫面 ─────────

rematchButton.addEventListener('click', () => {
  $('finished-error').hidden = true;
  connection.send({ type: 'rematch' });
});
$('export-replay-button').addEventListener('click', () => connection.send({ type: 'exportReplay' }));

function downloadReplay(replay: MatchReplay): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(replay, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `ctf-${replay.rules}-${replay.seed}-${replay.id}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$('lobby-button').addEventListener('click', () => connection.send({ type: 'leaveRoom' }));

// ───────── 畫面更新 ─────────

function showScreen(name: keyof typeof screens): void {
  for (const [key, element] of Object.entries(screens)) {
    element.hidden = key !== name;
  }
}

function render(): void {
  if (!room) return;
  if (room.phase === 'waiting') {
    showScreen('waiting');
    $('waiting-room-code').textContent = room.roomCode;
    $('waiting-rules').textContent = `${PLAYTEST_RULES[room.rules].label} · ${room.fixedSeed ? '指定種子' : '隨機種子'}`;
    return;
  }
  showScreen('game');
  const game = room.game;
  if (!game) return;

  // 記分板
  const seatA = room.seats.A;
  const seatB = room.seats.B;
  $('name-a').textContent = `${seatA?.nickname ?? ''}${room.yourTeam === 'A' ? '（你）' : ''}${seatA && !seatA.connected ? '（斷線中）' : ''}`;
  $('name-b').textContent = `${seatB?.nickname ?? ''}${room.yourTeam === 'B' ? '（你）' : ''}${seatB && !seatB.connected ? '（斷線中）' : ''}`;
  $('score-a').textContent = `${game.scores.A} 分`;
  $('score-b').textContent = `${game.scores.B} 分`;
  $('knockdowns-a').textContent = `擊倒 ${game.knockdowns.A}`;
  $('knockdowns-b').textContent = `擊倒 ${game.knockdowns.B}`;
  const nextRound = room.phase === 'finished' ? game.round : game.round + 1;
  $('round-label').textContent = game.phase === 'overtime' ? `延長賽 · 第 ${nextRound} 回合` : `第 ${nextRound} / ${CTF_CONFIG.regularMaxRounds} 回合`;
  $('room-label').textContent = `房號 ${room.roomCode}`;
  $('rules-label').textContent = room.scenario ? PLAYTEST_SCENARIOS[room.scenario].label : PLAYTEST_RULES[room.rules].label;
  $('stop-scenario-button').hidden = !room.scenario || room.phase === 'finished';

  // 場地
  const origin = myCharacter()?.position;
  const landing = moveShootDraft?.move && origin ? step(origin, moveShootDraft.move) : null;
  board.render({
    game,
    myId: room.yourCharacterId,
    highlight: canAct() && !landing ? (throwMode ? 'throw' : shootMode ? 'shoot' : 'move') : null,
    ...(landing ? { compound: {
      from: landing,
      targets: DIRECTIONS.map(direction => step(landing, direction)).filter(p => isInsideBoard(p, game.map)),
      selected: moveShootDraft?.shot ? step(landing, moveShootDraft.shot) : null,
    } } : {}),
    rules: room.rules,
    shootRange: room.range,
    flashIds,
  });

  // v0.5：旗子隱藏、預告中的提示（在場地上方）
  const flagStatus = $('flag-status');
  const flagText =
    game.flag.status === 'hidden'
      ? `旗子還沒出現，${game.flag.roundsLeft} 回合後公布位置`
      : game.flag.status === 'announced'
        ? `旗子 ${game.flag.roundsLeft} 回合後出現`
        : flagRerollText(game);
  flagStatus.textContent = flagText;
  flagStatus.hidden = flagText === '' || room.phase === 'finished';

  // 倒數
  const countdown = $('countdown-overlay');
  if (room.phase === 'countdown' && room.countdownRemainingMs !== null) {
    const left = room.countdownRemainingMs - (performance.now() - roomReceivedAt);
    countdown.textContent = String(Math.max(1, Math.ceil(left / 1000)));
    countdown.hidden = false;
  } else {
    countdown.hidden = true;
  }

  // 狀態列
  const me = myCharacter();
  const opponentSeat = room.yourTeam === 'A' ? seatB : seatA;
  let status = '';
  if (room.phase === 'countdown') {
    status = '比賽即將開始';
  } else if (room.phase === 'playing' && me && !me.position) {
    status = `你倒地了，${me.respawnCountdown} 回合後在重生點復活`;
  } else if (room.phase === 'playing') {
    const mine = room.yourAction ? `你選了：${describeAction(room.yourAction)}（時間到前可以改）` : '請選擇這回合的動作';
    const theirs = opponentSeat?.isAi ? '' : room.opponentReady ? ' · 對手已選好 ✓' : ' · 對手還在想…';
    // v0.7：自己過熱時在狀態列寫出來
    const overheated = me?.overheated ? ' · 你的槍過熱，這回合不能開槍' : '';
    status = mine + theirs + overheated + (me?.moveShootCooling ? ' · 你的槍正在冷卻' : '');
  }
  $('status-line').textContent = status;
  const priority = $('collision-priority');
  priority.hidden = game.collisionPriority === undefined;
  if (game.collisionPriority) {
    const holder = game.collisionPriority === 'A' ? '藍方' : '紅方';
    const scope = room.rules === 'MC3' ? '只適用於雙方同時進入地面旗所在的空格' : '適用於雙方同時進入同一空格';
    priority.textContent = `碰撞優先權：${holder}。${scope}。`;
  }

  // 按鈕
  const acting = canAct();
  const carrier = amCarrier();
  // 拿著旗子、v0.7：過熱時，射擊按鈕停用並顯示原因
  const blocked = shootBlockReason();
  if (blocked) shootMode = false;
  moveShootButton.hidden = !supportsMoveShoot(room.rules);
  $('move-shoot-keys').hidden = moveShootButton.hidden;
  moveShootButton.disabled = !acting || blocked !== null;
  moveShootButton.setAttribute('aria-pressed', String(Boolean(moveShootDraft)));
  moveShootButton.textContent = moveShootDraft ? '取消移動射擊' : blocked ? `移動射擊（${blocked}）` : '移動射擊';
  moveShootConfirm.hidden = !moveShootDraft;
  moveShootConfirm.disabled = !acting || Boolean(blocked) || !moveShootDraft?.shot;
  if (moveShootDraft && !moveShootDraft.move) setHint('點亮格或按 WASD 選移動方向。Esc 取消。');
  if (moveShootDraft?.move) {
    const direction = DIRECTION_TEXT[moveShootDraft.move];
    setHint(moveShootDraft.shot
      ? `往${direction}移動，往${DIRECTION_TEXT[moveShootDraft.shot]}射擊。確認前可重選。`
      : `預計向${direction}移動。點亮格或按方向鍵選射擊方向，WASD 可重選移動。`);
  }
  shootButton.disabled = !acting || blocked !== null;
  shootButton.title = blocked ?? '';
  shootButton.textContent = carrier ? '射擊（拿著旗子不能用）' : blocked ? `射擊（${blocked}）` : '射擊';
  shootButton.classList.toggle('active', shootMode);
  if (shootMode && me) {
    const range = shootRangeOf(me, { ...CTF_CONFIG, shootRange: room.range });
    const diagonal = PLAYTEST_RULES[room.rules].diagonal ? `、斜射 ${rangeInDirection('upLeft', range)} 格` : '';
    setHint(`直射 ${range} 格${diagonal}。點格子選方向，亮格標出射程。再按一次「射擊」取消。`);
  }
  const landings = acting && carrier && me?.position && supportsThrow(room.rules) ? throwChoices(game, me.position) : [];
  throwButton.hidden = !supportsThrow(room.rules);
  throwButton.disabled = landings.length === 0;
  throwButton.setAttribute('aria-pressed', String(throwMode));
  throwButton.classList.toggle('active', throwMode);
  throwButton.textContent = throwMode ? '取消投擲' : '投擲旗子';
  if (throwMode) setHint(`點亮格投旗（${landings.map(t => DIRECTION_TEXT[t.direction] + ' ' + t.distance + ' 格').join('、')}）。Esc 取消。`);
  dropButton.disabled = !acting || !carrier;
  stayButton.disabled = !acting;

  // 紀錄
  const log = $('event-log');
  log.replaceChildren(
    ...logLines.map((line) => {
      const item = document.createElement('li');
      item.textContent = line;
      return item;
    }),
  );

  // 結束畫面
  const panel = $('finished-panel');
  if (room.phase === 'finished' && room.result) {
    const { title, reason } = describeResult(room.result, room.yourTeam);
    $('finished-title').textContent = title;
    $('finished-reason').textContent = `結束原因：${reason}`;
    $('finished-stats').textContent = `分數 ${game.scores.A} : ${game.scores.B} · 擊倒數 ${game.knockdowns.A} : ${game.knockdowns.B}（藍 : 紅）`;
    // v0.5：結束畫面顯示這一場的種子，方便之後用對打指令或測試重現
    $('finished-seed').textContent = room.seed === null ? '' : `這一場的種子：${room.seed}`;
    const summary = room.summary;
    $('finished-summary').textContent = summary
      ? `投旗 ${summary.throws}、放旗 ${summary.drops}、同一面旗最多投 ${summary.maxThrowsPerFlag} 次 · 裂牆拆除 ${summary.destroyed}/${summary.breakable} · 射擊 ${summary.shots}、命中 ${summary.hits}、擊倒 ${summary.knockdowns}` : '';
    const mySeat = room.seats[room.yourTeam];
    let rematchText = '';
    if (opponentSeat?.left) rematchText = '對手已經離開房間。';
    else if (mySeat?.wantsRematch) rematchText = '等待對手同意再來一場…';
    else if (opponentSeat?.wantsRematch) rematchText = '對手想再來一場！';
    $('rematch-status').textContent = rematchText;
    rematchButton.disabled = Boolean(opponentSeat?.left) || Boolean(mySeat?.wantsRematch);
    panel.hidden = false;
  } else {
    panel.hidden = true;
  }
}

/** 倒數條：每一格畫面更新一次 */
function animateTimer(): void {
  let ratio = 0;
  if (room?.phase === 'playing' && room.roundRemainingMs !== null && room.roundTotalMs) {
    // 倒數條照伺服器告訴我們的「這回合實際總秒數」畫（有人倒地時比較短）
    const left = room.roundRemainingMs - (performance.now() - roomReceivedAt);
    ratio = Math.max(0, Math.min(1, left / room.roundTotalMs));
  }
  timerFill.style.width = `${ratio * 100}%`;
  if (room?.phase === 'countdown' && room.countdownRemainingMs !== null) {
    const left = room.countdownRemainingMs - (performance.now() - roomReceivedAt);
    $('countdown-overlay').textContent = String(Math.max(1, Math.ceil(left / 1000)));
  }
  requestAnimationFrame(animateTimer);
}
requestAnimationFrame(animateTimer);
