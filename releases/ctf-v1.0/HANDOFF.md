# CTF v1.0 GS · Phase 6.3 交接

**四檔 AI 的建置提交為 `4a6b45f`。** 正式選單依序為簡單 `easy`、普通 `normal`（預設）、困難 `hard`、大師 `master`。簡單、困難的 botVersion 仍是 `phase61-1`，普通、大師改為 `phase63-1`。GS 結算與回放格式仍沿用 RC.1。[本輪校準、回放與真人驗收](../../research/phase6.3/REPORT.md) · [Master 原版評測](../../research/phase6.2/REPORT.md) · [前三檔](../../research/phase6.1/REPORT.md)

使用者已完成人測，選定 **GS 單旗命中奪旗** 為 game-room 第一版唯一預設。機制研究結束，等正式玩家回饋。RC.1 當時以 W 開試玩房，Phase 6.0 起統一使用 GS。未做平台整合，未發正式版。

- [研究來源](https://github.com/RavenCH-oc/game-design-lab/commit/d9601b4193479cc071d4bdbd074418a0f8d05e07)。`ctf-v1.0-rc.1` 固定規則基準 `320be89`，只含當時的歷史 AI。四檔 AI 請使用下方指定的提交。
- [完整玩家規則](RULES.md) 是正式規格。GS 沿用 G 柱子、P 旗點、M 快捷移射及單旗計分，無碰撞優先權、拆牆、投旗或雙旗。核心規則設定取 getConfig()，房間計時另見下方契約，不可用舊大廳預設。其 map 欄位為歷史通用參數，實際 G 地圖由內建 pillars 生成，勿依 map 自建地圖。

## 取得與安裝

在獨立來源目錄執行，使用 Git、Node 24.19.0 與 npm，保留開發依賴。

```powershell
git clone --branch feat/ctf-phase6.3-human-feedback --single-branch https://github.com/RavenCH-oc/game-design-lab.git ctf-rc
Set-Location ctf-rc
git switch --detach 4a6b45fdabdd10b1c2f66d37f11cb33bfde37521
npm.cmd ci
npm.cmd run ctf:release
Get-FileHash dist/ctf-v1.0/*
```

將 **dist/ctf-v1.0/** 的 index.mjs、index.d.mts 一起複製進平台伺服器的版本化目錄，下面假設在 ./ctf-v1.0/。產物從指定提交生成，Git 不追蹤 dist。Node ESM，唯一外部匯入為內建 node:util，無 npm 執行期依賴。不要把權威模組交給瀏覽器。遊戲核心不含 WebSocket、資料庫、計時器、帳號或畫面。

產生流程使用 package-lock 鎖定的 esbuild 0.25.12。ctf:phase5:prepare 串接 games/ctf/{phase5,phase41,phase4}/build.mjs 與 playtest/prepare.mjs。由原核心副本套 research/B.patch、phase2/patches/straightP.patch、straightFix.patch、phase3/prototype.patch、ai.patch，再產生各階段副本。柱子依賴 research/phase2/routes.ts。交付 [build.mjs](build.mjs) 內嵌 GS 固定局面，打包 [入口](entry.mjs)、phase51/variants.ts、Phase 4 結算與合法動作、Phase 5 策略及公開投影、phase61/production.ts、phase62 的推演與權重。型別由同一核心 types.ts、config.ts 和 [API 宣告](api.d.mts) 產生，移動方向收窄為正交。最後 [check.mjs](check.mjs) 從記憶體獨立載入比對，不需人工套補丁。

## 伺服器最小範例

```js
import * as gs from './ctf-v1.0/index.mjs';
const seed = 851109;
let state = gs.createInitialState(seed);
const initial = gs.toPublicState(state);
const bot = gs.createBot('normal', 'B1');
const rounds = [];
const actions = {
  A1: { type: 'moveShoot', moveDirection: 'right', shootDirection: 'up' },
  B1: bot(gs.getCharacterView(state, 'B1'))
};
const next = gs.resolveRound(state, actions);
state = next.state;
const frame = { round: state.round, actions, events: next.events, state: gs.toPublicState(state) };
rounds.push(frame);
const replay = {
  version: 'ctf-v0.8-playtest-6', rules: 'GS', config: gs.getConfig(),
  seed, map: initial.map, initial, rounds, roundCount: state.round,
  scores: state.scores, knockdowns: state.knockdowns, result: state.result,
  status: state.result ? 'finished' : 'playing'
};
gs.verifyReplay(replay);
```

每場種子為 uint32，無效或生成失敗需明示。位置為左上起算的零基 x、y。公開狀態含 map、characters、flag、lastFlagSpawn、flagIdleRounds、round（已完成數）、phase、scores、knockdowns、result。旗狀態為 hidden、announced、onGround 或 carried，只有 carried.carrierId 決定旗權。角色倒地 position 為 null。只廣播公開副本及已結算事件。seed、rngState、未預告旗點和對方待送動作不得進公開封包。完整回放限賽後，公開前移除個資。

### 送件與 AI

- 伺服器依座位綁定 A1／B1，驗證場次、回合、動作欄位和方向，拒絕額外資料。動作為 stay、dropFlag、move 加 direction、shoot 加 direction、moveShoot 加 moveDirection 與 shootDirection。正交 up/down/left/right，原地射擊另有 upLeft/upRight/downLeft/downRight。非法動作可能產生 invalidAction 並視為等待，勿把原始不可信輸入直接廣播。
- legalActions(publicState,id) 給可選動作，排除越界、牆與敵方出生點；不預知碰撞。shootRange(character) 回傳直射距離，另查持旗、倒地、overheated、moveShootCooling 決定能否開火。
- 每場每座建立一個策略實例。只對在場角色每回合呼叫一次，傳入 `getCharacterView` 的公開視野。重連沿用實例，重賽重建。歷史 ID codex、attacker、runner、random 仍可供研究使用，版本 `phase51-1`。
- `gs.createBot('master', 'B1')` 使用可重現的固定策略亂數流。可用第三參數指定獨立數字種子以變換猜招，需重建決策時另記該值，勿傳入地圖種子或旗點 RNG。一般回放以實際結算的動作驗證，不需重新跑 AI。
- 大師在 CPU 同步執行，權重內嵌於模組。大量房間同時就緒時分批排程並量測事件迴圈延遲，策略運算期間仍應保留同一回合起始的公開快照。無需部署研究資料或模型服務。

## game-room 房間計時契約

- 由平台的房間伺服器管理。好友房由房主、AI 房由玩家在開房時設定 `roundSeconds`，僅接受數字型整數 2～10，省略預設 4。加入、送招、重連、重賽都不能覆寫。開局倒數固定 3 秒。試玩固定局面另用預設 4 秒。
- 每回合開始時只要有角色倒地離場，就用設定秒數的一半，5 秒房精確計 2500 ms。所有人回場後恢復原值。以伺服器開始時間加本回合長度為截止，逾時動作無效。至少一名在場真人且在場真人全都送齊時提前結算，之前可以改選。無在場真人則等到截止。缺件用 stay，每回合只結算一次。
- 試玩房的 `RoomView` 提供房間 `roundSeconds`、本回合 `roundTotalMs` 與快照當下的 `roundRemainingMs`，客戶端依本地單調時鐘扣去收到後的耗時。平台可用等效的同步截止時間。重連同步同局、本人待送動作與剩餘時間，重賽換局 ID 並重建計時器、AI、輸入、事件與回放，保留房間秒數。
- `getConfig().roundSeconds` 的歷史值 3 保留給核心設定與回放相容性。請勿據此啟動房間計時，也不要把房間秒數寫回核心或舊回放。試玩斷線寬限仍是 30 秒。[試玩伺服器](../../server/roomManager.ts) · [協定](../../server/protocol.ts)

## 操作與移交提示

參考 [快捷輸入](../../web/src/moveShootInput.ts) 和 [事件呈現](../../web/src/main.ts)。Shift＋WASD 或相鄰合法格右鍵只預覽；放開 Shift 後方向鍵或落腳格旁左鍵立即送一個完整動作。X／畫面按鈕保留，Esc 取消。只攔截棋盤相關右鍵，過濾長按和重複點擊。換回合、倒地、離房、重連、重賽清除預覽；逾時不拆成移動。

使用者認為預判與行動選擇有趣，但有時打中後忘記自己已持旗。正式 UI 要讓旗權變化一眼可見。

1. 先放旗、移動、拾取、得分，再判射擊及同步傷害。可能同回先有被射者的 flagPickedUp。有效傷害有 damaged，致命時另有 knockedDown。接著 flagDropped.reason 為 hit 或 knockedDown，**緊接**射手的 flagPickedUp。兩筆 characterId 分別是失旗者、奪旗者；用 damaged.byId 與 characterId 交叉核對。主動 dropped、單純 shot.hitId 或無敵擋下不算。已得分就沒有旗可奪。
2. 收到結算立刻按新 state 更新旗標、持旗禁射、移射冷卻與過熱原因。由掉落格到射手格做旗幟轉移動畫，雙方分別顯示「你奪旗了」「你失旗了」及不同音效。按局 ID、回合及事件索引去重。動畫不能寫回狀態、阻塞輸入或延長時鐘。

## 回放、驗收與更新

verifyReplay 接受 GS v6，成功回傳末幀公開狀態，差異拋錯。比對設定、實圖、開局、逐回事件與公開狀態、比分、擊倒、結果及可選摘要。正式保存另加 id、players、botVersion，參考 [格式](../../server/replay.ts)。支援三個原 GS scenario，正常平台不填。opponentLeft 是房間裁決，核心無法驗證斷線事實。重播一致性不證明封包真實性。v1–v5 留給實驗庫原 CLI，勿改寫為 v6。

- [ ] 用 [三份回放](../../research/phase5.1/replays/) 核對 284 回合及結局，確認篡改事件會失敗。
- [ ] 雙真人與四種 AI、同格彈回、移射取消／冷卻、過熱、無敵、重生、主動放旗、持旗禁射及得分優先。
- [ ] 同步提交、替換、提早結算、逾時、斷線重連、重賽及重複封包；確認無私有資訊洩漏。
- [ ] 851109 第 9–10、22–23 回奪旗與即時反搶；驗證提示、音效、標記和計時獨立。851110 前 131 回合無分，留意互等。研究保留組首分者 23/32 勝，攻擊型對 Codex 4/4 勝；這些小樣本不代表真人平衡。
- [ ] 新核心在實驗庫另開版本，保留舊 tag、模組和回放路由，重跑契約與平台測試，記錄來源 SHA 與檔案雜湊。未經玩家回饋與授權不調參。完成平台驗收前不建立正式 v1.0.0。
