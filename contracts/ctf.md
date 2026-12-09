# CTF 核心整合契約

原版 A 與 CP、EP、T、W、TW 相容於 `ctf-phase3-baseline`。第四輪分支新增 G、M、GM。固定種子只在相同版本、規則、AI 與動作序列下重現整場。

## 初始化與結算

以 Node 24.19.0、ES modules 驗證。安裝鎖定依賴並執行 `npm.cmd run ctf:phase4:prepare`，由歷史補丁與獨立 Phase 4 差異產生各版 TypeScript 引擎。原版純核心只需 [games/ctf/core](../games/ctf/core/)。以下為根目錄模組的呼叫方式：

```ts
import { getCharacterView, toPublicState } from './games/ctf/core/index.ts';
import { engineFor } from './games/ctf/playtest/engine.ts';
import { roomConfig } from './games/ctf/playtest/rules.ts';

const config = roomConfig('TW');
const engine = engineFor('TW');
const state = engine.createInitialState(config, 42);
const opponent = engine.createBot('attacker', 42, 'B1', config);
const actions = {
  A1: { type: 'move', direction: 'right' } as const,
  B1: opponent(getCharacterView(state, 'B1')),
};
const next = engine.resolveRound(state, actions, config);
const publicFrame = { state: toPublicState(next.state), events: next.events };
```

- `roomConfig(rules, base?)` 複製 [CtfConfig](../games/ctf/core/config.ts)，套用預設射程與投擲開關。初始化接受 uint32 種子及選用的固定地圖（width、height、spawnPoints、walls）；P 合格旗點不足時建局失敗。W/TW 的牆由既有標記或種子選取。預設定義見 [rules.ts](../games/ctf/playtest/rules.ts)。
- 權威端持有完整 GameState，內含 seed、rngState。公開副本包含地圖、雙方位置、HP、擊倒、過熱、旗子、回合、比分與 result；以 toPublicState/getCharacterView 取得。對手未結算的輸入留在伺服器。
- 每回合提交以角色 ID 為鍵的動作。move 為四向；shoot 的方向隨預設，EP/T/W/TW 含斜射。另有 stay、dropFlag，以及 T/TW 的四向 throwFlag。缺席輸入以待命處理，倒地者不呼叫 bot。有效性由核心裁定。
- resolveRound 同步結算，回傳新狀態與有序 GameEvent 陣列。事件以 type 分流，例如 moved 有 characterId/from/to，shot 有 shooterId/from/endPosition/hitId/range，scored 有 team/scores。第三輪增加 flagThrown、wallDestroyed 與射擊命中裂牆的位置。UI 依順序呈現事件並顯示結算後快照。計時、房號、重連、特效與收集動作屬於外層。
- 預設先取 3 分獲勝；正規賽 200 回合依比分、擊倒順序判定，同值進延長，依得分或單方擊倒判定，250 回合為上限。讀取 state.result 的 winner 和 reason，平手 winner 為 null。房間層可另記 opponentLeft。精確事件、旗子階段與終局型別見 [原版型別](../games/ctf/core/types.ts) 和 [第三輪差異](../research/phase3/prototype.patch)。
- 每局、每角色建立一次 bot。createBot 由比賽種子與角色 ID 派生 AI 種子，回傳接收 CharacterView 的函式。維持閉包的逐回決策歷史。固定局面由 [scenarios.ts](../server/scenarios.ts) 還原開局與在場回合的 AI 呼叫。

## 第四輪差異

- G 和 GM 使用獨立的 11×11 鏡像柱子生成器。指定地圖會重新計算 P 候選清單，供固定局面與重播使用。生成失敗會回報種子及嘗試上限。[柱子生成器](../games/ctf/phase4/pillars.ts)
- M 和 GM 接受 `{ type: 'moveShoot', moveDirection, shootDirection }`，兩方向皆為 `up/down/left/right`。完整動作一次提交。核心依次移動、撿旗、得分、並行傷害。移動失敗或同回合撿旗時取消射擊。成功移動仍重置原地連射。
- 實際發射的事件沿用 `shot` 並帶有 `moveShoot: true`、射程 1 與移動後的 `from`。落空仍會冷卻。取消可由對應的 `moveBlocked` 或 `flagPickedUp` 與無 `shot` 判讀。
- M、GM 公開角色欄位 `moveShootCooling` 代表本回合禁止射擊。結合上場位置、`overheated`、旗子持有者與規則 ID 即可判斷可用性。冷卻一回合後解除，重生時清除。舊格式或未啟用 M 的局面可以省略此欄。
- G、M、GM 對局使用 `ctf-v0.8-playtest-3` JSON。回放 CLI 仍接受 v1、v2。Phase 4 固定局面的玩家為 A，開局從同版本固定局面還原。配對及型別入口見 [rules.ts](../games/ctf/playtest/rules.ts) 和 [engine.ts](../games/ctf/playtest/engine.ts)。

## 回放與版本交付

Phase 4.1 的 `MC1/MC2/MC3` 仍使用 `moveShoot` 動作及 M 的生命、冷卻、計分。MC1 允許在角色碰撞後從停留點發射；若是牆壁、邊界或敵方重生點則取消。MC2／MC3 公開 `collisionPriority?: Team`。符合條件的爭格完成移動後發送 `collisionPriorityUsed`，內有 `winner`、`next`、`position`、`atFlag`。MC3 只在目標為可撿地面旗時使用。新案匯出 v4，舊版 ID 與欄位維持可讀。使用 `npm.cmd run ctf:phase41:prepare` 產生本分支的試玩核心。[規則與回放說明](../docs/ctf-human-playtest-phase4.1.md)

真人 JSON 格式為 ctf-v0.8-playtest-2，現有 CLI 也接受 ctf-v0.8-playtest-1。內容含規則、設定、種子、地圖、雙方玩家及 bot、每回合 actions/events、終局；v2 可含公開狀態、局面 ID、摘要。匯出與公開直播的權限由呼叫端控制。研究 JSONL 首列記錄開局，後續含動作、事件與完整狀態（含私有亂數）。固定局面依指定的研究 JSONL 還原。[真人格式](../server/replay.ts) · [逐回核對](../server/replayCli.ts) · [研究重播](../research/phase3/replay.mjs)

整合時先固定 tag 及解析出的 commit。最小原版交付為 core 加所需 bots；六案交付需保留 games/ctf、研究補丁、phase2/routes.ts、phase3 的 ai.ts 與 mechanics.ts，以及 prepare 所用相對位置。最簡單的方式是檢出整個 tag，完成 prepare，透過上述入口接入平台；有固定局面時一併供應對應回放和載入器。使用同版本契約、規則及回歸資料驗證。日後可封裝成有型別宣告的版本化套件，本次交付以 Git 為準。
