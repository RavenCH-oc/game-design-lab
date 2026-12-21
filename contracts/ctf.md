# 方塊格奪旗 v1.0 整合契約

[唯一正式規則](../docs/ctf-rules.md) · [交付步驟](../releases/ctf-v1.0/HANDOFF.md) · [逐檔清單](../releases/ctf-v1.0/FILES.txt) · [驗證與成本](../research/phase6.4/REPORT.md) · [歷史契約](ctf-history.md)

## 大廳登記

- `ctf`　方塊格奪旗，1 對 1，支援單人 AI。唯一規則為 GS。
- 同步移動與射擊，命中持旗者就能奪旗，先把旗帶回己方底線三次獲勝。
- 一局可先標約 4 分鐘。128 場 AI 對戰中位數 65 回合，按每回合 4 秒加 3 秒開局約 4 分 23 秒。中間一半為 57～77 回合。提早結算、倒地會縮短，動畫和選較長秒數會延長。此為估算，尚無 Discord 真人時長分布。
- 4:3 縮圖建議以中央旗幟為焦點，兩側放不同色的方塊角色與鏡像柱子，用短射線表現旗權轉移。此批沒有圖片、字型或音效，無第三方素材授權需求。

| AI ID | 顯示名稱 | 版本 |
| --- | --- | --- |
| easy | 簡單 | phase61-1 |
| normal | 普通（預設） | phase63-1 |
| hard | 困難 | phase61-1 |
| master | 大師 | phase63-1 |

## 檔案與入口

將 [games/ctf/official](../games/ctf/official/) 依 [FILES.txt](../releases/ctf-v1.0/FILES.txt) 保留相對路徑整份複製，含 `bots/master/weights.ts`。從 [index.ts](../games/ctf/official/index.ts) 匯入。僅限伺服器使用。Node 24.23，最低 22.18，ESM 專案 `"type": "module"`，TypeScript 開啟 `strict`、`erasableSyntaxOnly`、`allowImportingTsExtensions`、`verbatimModuleSyntax` 與 `noEmit`。不用安裝套件、建置或準備模型。

[資料型別](../games/ctf/official/core/types.ts) · [登記表](../games/ctf/official/metadata.ts) · [回放結構](../games/ctf/official/replay.ts)

| 匯出 | 契約 |
| --- | --- |
| `gameInfo`、`difficulties`、`isDifficulty(kind: string)` | 遊戲資訊、四個 ID／名稱／版本、`Difficulty` 型別守衛。預設取 `gameInfo.defaultBot` |
| `getConfig(): CtfConfig` | 固定規則副本。`bots`、`map` 含歷史相容欄位，勿轉成玩法或生成選單。棋盤以實際 `state.map` 為準 |
| `isValidSeed(value)`、`createInitialState(seed: number): GameState` | 伺服器產生 0～4294967295 整數。開局 `round=0`，代表已結算零回合 |
| `getCharacterView(state, id): CharacterView` | `{ selfId, state: PublicGameState }`，真人與 AI 同視野 |
| `toPublicState(state): PublicGameState` | 公開快照，可供共用畫面或觀眾投影。平台目前不開放觀戰 |
| `legalActions(state, id): Action[]`、`isLegalAction(state, id, value): value is Action` | 接受公開場面。解碼 JSON 後檢查完整動作，包含方向、地形與角色限制。倒地、終局或未知座位沒有可選動作。雙方碰撞留待同步結算 |
| `shootRange(character): number` | 當前站射的正交射程。是否可以射擊看合法動作 |
| `resolveRound(state: GameState, actions: ActionMap): ResolveOutput` | 只結算一次，回傳新完整 `state` 與有序 `events: GameEvent[]` |
| `getResult(state): GameResult \| null` | 進行中為 null。終局有 `winner`（A、B 或平手 null）與 `reason` |
| `createBot(kind: Difficulty, id: string, strategySeed = 0): Bot` | 回傳 `(view: CharacterView) => Action`。選填策略種子獨立於遊戲亂數 |
| `verifyReplay(record: MatchReplay): PublicGameState` | 受控 GS v6 回放逐回合驗證，失配拋錯。`replayVersion` 保留 `ctf-v0.8-playtest-6` 字串 |

## 最小可執行範例

在 ESM 專案根目錄存成 `example.ts`，執行 `node example.ts`。固定數字只供重現。

```ts
import * as gs from './games/ctf/official/index.ts';

let state = gs.createInitialState(42);
const a = gs.createBot('normal', 'A1');
const b = gs.createBot('master', 'B1');
while (!gs.getResult(state)) {
  const actions: gs.ActionMap = {};
  for (const c of state.characters) {
    if (!c.position) continue;
    const view = gs.getCharacterView(state, c.id);
    const action = (c.id === 'A1' ? a : b)(view);
    if (!gs.isLegalAction(view.state, c.id, action)) throw Error('動作不合法');
    actions[c.id] = action;
  }
  state = gs.resolveRound(state, actions).state;
}
console.log(state.round, state.scores, gs.getResult(state));
```

## 平台轉接與時序

1. 同一 Discord 活動可有多局，每局獨立持有狀態。房主 A1，加入者或 AI 為 B1。第二人加入或單人選 AI 後開始，開局後禁止中途加入。由平台保管 Discord 身分對應，不能讓客戶端自選席位。舊平台的 `listBots` 可轉接 `difficulties`，舊 `createBot` 的地圖種子與設定參數不可直接傳入新簽名。
2. **房主或單人玩家開房時選 2～10 整秒，預設 4 秒。** 以 `gameInfo.roundSeconds` 驗證，開局鎖定。`getConfig().roundSeconds = 3` 是回放歷史值，禁止當房間預設。開局倒數仍為 3 秒。game-room 伺服器在每回合開始訂截止時間，任一角色倒地即用一半（5 秒變 2500 ms）。客戶端依伺服器時間與截止時間顯示剩餘量。
3. 每局每個 AI 座位只建立一次。從回合開始快照決策，每個在場回合呼叫一次，倒地略過。勿因重送、重連或重畫重算。相同視野序列與策略種子可重現。AI 不接收其他玩家待送動作、完整場面或對手內部資訊。
4. 平台按場次、身分、回合和截止時間篩選，再呼叫 `isLegalAction`。只保留最後一個合法的完整操作。移射必須一次送齊兩方向。至少一名真人角色在場且所有在場真人均已提交即可提早結算，否則等截止。沒收到操作就省略該鍵，視為 `stay`。避免把未驗證輸入送入核心，`invalidAction.action` 可能帶回原輸入。
5. `ActionMap` 以 A1／B1 為鍵。`move` 用 `direction`，正交為 `up/down/left/right`。`shoot` 另可選 `upLeft/upRight/downLeft/downRight`。`moveShoot` 的 `moveDirection`、`shootDirection` 都限正交。`dropFlag`、`stay` 只需 `type`。
6. 同步呼叫結算，儲存新狀態。只下發公開投影、已結算安全事件及房間資訊。**完整 GameState、seed、rngState、未公開旗點與原始回放不得進入玩家資料**，包含終局、錯誤和除錯訊息。`safeFlagCells` 是公開候選集合，`hidden` 沒有下一個位置，`announced.nextPosition` 才是預告。勿把房間私有資料掛在核心狀態上。

## 事件、旗權與重連

按回傳順序播放。動作檢查後依序為主動放旗、同步移動或受阻、踏入拾旗、得分、射擊與傷害、倒地和連射更新、重生及旗子倒數、閒置重抽、延長或終局。移射實際開火才有 `shot.moveShoot`。雙方可同時命中。

- `flagDropped(reason=dropped)` 是主動放下。被命中失旗則為 `hit` 或 `knockedDown`，緊接射手的 `flagPickedUp`。把這一對播成直接轉移，無須插入地上停留。`shot.hitId` 無法單獨判斷得旗，無敵可觸發 `shotBlockedByInvulnerable`。
- 同回合可先撿旗再被奪。`scored` 已完成的得分不會被後續射擊撤銷。站在己方底線射中持旗者也要等下一回合得分步驟。動畫結束以公開快照校正。
- Discord 斷線保留 **30 秒**，遊戲照常走，缺動作同上。同活動同使用者的新連線接替舊連線，保留原局 AI 記憶。重送當前公開快照、席位、房間狀態、己方送件情況與截止時間即可重畫，無需事件歷史。
- 一方離開或逾期由平台判另一方勝（`opponentLeft`），不冒充核心 `GameResult`。無真人剩餘時回收房間。重賽保留房間秒數，換新種子、重建狀態和所有 AI，清空送件並重跑開局倒數。
- 終局取消計時器，僅留結算和重賽必要資訊。離房、重賽、房間銷毀時平台清除舊回呼、連線引用、狀態、事件和 AI 閉包。核心沒有背景工作或跨房累積的快取。唯讀主機上不寫檔。回放只重算已紀錄操作，無法證明離線事實或 AI 身分。v1～v5 仍由 lab 歷史工具處理。

## 手機與呈現

直橫皆可，建議直式。360×740 上方預留約 47 px 給 Discord，棋盤下放操作列。800×360 可左右排列，避開右側覆蓋區，棋盤保持正方形。觸控按鈕至少約 44 px。點相鄰格移動，射擊開八向選擇，移射先選落點再選射向，可取消預覽，放旗和等待有獨立按鈕。不能依賴滑鼠懸停或實體鍵盤。鍵鼠快捷鍵見[玩家規則](../docs/ctf-rules.md)。

由 game-room 定義 `protocol.ts` 與連線轉接，使用相對路徑和既有連線。iframe 內不依賴彈窗、外部網址或持久瀏覽器儲存。素材交由平台製作並記錄授權。

## 限制與待釐清

此契約只交付 GS 及四檔 AI。固定局面僅用於 lab 與歷史回放，正式開房不接受指定局面或種子。無待決玩法問題。Discord 實機操作、安全區與 512 MB 共用上限下的實際房間容量須在平台接線後確認。若有核心問題，回報 game-design-lab 以新版本交付，接手端請勿自行改寫規則或 AI。
