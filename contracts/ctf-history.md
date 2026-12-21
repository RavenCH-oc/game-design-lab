> 歷史契約，記錄舊引擎與回放。平台請使用 [GS v1.0 契約](ctf.md)。

# CTF 核心整合契約

正式試玩使用 GS 與 v6 回放。Phase 6.1 的發布模組以 `createBot(kind, id)` 建立 `easy`、`normal`（預設）或 `hard`，回放記錄 `phase61-1`。每局每座建立一次，重連沿用，重賽重建。舊腳本供研究與歷史回放使用。[實作及驗收](../research/phase6.1/REPORT.md)

獨立核心的取得、公開視野、送件和驗證見 [CTF v1.0 RC.1 交接](../releases/ctf-v1.0/HANDOFF.md)。以下各節也保存歷史引擎與回放契約。

原版 A 與 CP、EP、T、W、TW 相容於 `ctf-phase3-baseline`。第四輪分支新增 G、M、GM。固定種子只在相同版本、規則、AI 與動作序列下重現整場。

## 初始化與結算

以 Node 24.19.0、ES modules 驗證。安裝鎖定依賴並執行 `npm.cmd run ctf:phase5:prepare`，由歷史補丁與獨立 Phase 4 差異產生各版 TypeScript 引擎。原版純核心只需 [games/ctf/core](../games/ctf/core/)。以下為根目錄模組的呼叫方式：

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

Phase 4.1 的 `MC1/MC2/MC3` 仍使用 `moveShoot` 動作及 M 的生命、冷卻、計分。MC1 允許在角色碰撞後從停留點發射；若是牆壁、邊界或敵方重生點則取消。MC2／MC3 公開 `collisionPriority?: Team`。符合條件的爭格完成移動後發送 `collisionPriorityUsed`，內有 `winner`、`next`、`position`、`atFlag`。MC3 只在目標為可撿地面旗時使用。新案匯出 v4，舊版 ID 與欄位維持可讀。使用 `npm.cmd run ctf:phase5:prepare` 產生本分支的試玩核心。[規則與回放說明](../docs/ctf-human-playtest-phase4.1.md)

真人 JSON 格式為 ctf-v0.8-playtest-2，現有 CLI 也接受 ctf-v0.8-playtest-1。內容含規則、設定、種子、地圖、雙方玩家及 bot、每回合 actions/events、終局；v2 可含公開狀態、局面 ID、摘要。匯出與公開直播的權限由呼叫端控制。研究 JSONL 首列記錄開局，後續含動作、事件與完整狀態（含私有亂數）。固定局面依指定的研究 JSONL 還原。[真人格式](../server/replay.ts) · [逐回核對](../server/replayCli.ts) · [研究重播](../research/phase3/replay.mjs)

整合時先固定 tag 及解析出的 commit。最小原版交付為 core 加所需 bots；六案交付需保留 games/ctf、研究補丁、phase2/routes.ts、phase3 的 ai.ts 與 mechanics.ts，以及 prepare 所用相對位置。最簡單的方式是檢出整個 tag，完成 prepare，透過上述入口接入平台；有固定局面時一併供應對應回放和載入器。使用同版本契約、規則及回歸資料驗證。日後可封裝成有型別宣告的版本化套件，本次交付以 Git 為準。

## Phase 5 雙旗實驗契約

先執行 `npm.cmd run ctf:phase5:prepare`。以 `roomConfig('GF')` 或 `roomConfig('GMF')` 配合相同 ID 的 `engineFor`。GF 只開雙旗，GMF 再開 M。兩者沒有投擲、拆牆或 MC1。預設無碰撞優先權。獨立實驗可在初始化前將 config.contest 設為 `emptyCell` 或 `groundFlag`，建局、bot 與每步結算傳同一份設定。後者要求兩人均無旗且爭進有地面旗的空格，重疊時只轉移一次。大廳未另列排列組合。

- [雙旗入口](../games/ctf/phase5/engine.ts) 提供 initialDual、resolveDual、getCharacterView、toPublicState、slots、holding。共用試玩狀態的根層 flagId 為 F1，second.flagId 為 F2。兩個槽各自保存 flag、lastFlagSpawn、flagIdleRounds。僅 carried.carrierId 指示持有者，角色不存第二份旗號。取用時以 slots(state) 依序檢視。單旗沒有 second、flagId 或 secondRng。
- 私有 seed、rngState、secondRng 全部從公開副本移除。CharacterView 為 {selfId,state}。兩旗亂數分別由 fnv1a 對 phase5:F1:種子與 phase5:F2:種子派生。雙旗策略忽略建局傳入的種子，以公開局面決定同值選項。每局每角重建閉包。房間只在完賽顯示種子。
- state.round 是已完成回合數。α／β 先隱藏 2／7 回合，預告 2 回合，下一回合開始可取。後續各自隱藏 2、預告 2。G 固定地圖重驗柱距、鏡像、出生區、連通及 P 上下區容量，失敗拋 RangeError。隨機圖用 dualMap 取得 seed、mapSeed、retries、map。首抽沿用 G，重抽種子為 fnv1a(phase5:map:種子:重抽序號)。各旗按 y 遞增只在 x=5 的 0–3 或 7–10 抽位，排除自身前次位置與另一地面／預告旗。無候選則隱藏剩 1 再試，不推進 RNG。既有預告不改位。閒置 20 回合沿用原重置條件，持有中不重抽。
- WebSocket 延用 room.game 和 events。flagAnnounced、flagAppeared、flagPickedUp、flagDropped、flagRerolled、scored 皆具 flagId。旗點優先權事件附第一個地面旗 ID。主動放下依角色順序，拾取、得分、階段推進各依 F1、F2，傷害掉落依原同步命中順序。移入重疊格只取第一面，持旗不換旗，撿旗取消移射。
- 先收集雙方得分再發 scored，每筆含同一份更新後比分，之後結算射擊與死亡。整回合後才判勝。正規賽至少三分且領先，200 回合比分再比擊倒。延長只認單方得分，無分才看單方擊倒，250 回合為上限。
- GF、GMF 使用 `ctf-v0.8-playtest-5`。MatchReplay 保存 rules、config、seed、map、players、initial、可選 scenario、rounds（含 actions、events、公開 state）、scores、knockdowns、status、result 和 roundCount。場景需相同版本的 scenarioOpening。CLI 依動作重算，不呼叫 bot。v1–v4 沿用原引擎，不需遷移。此契約只在實驗庫驗證。

## Phase 5.1 單旗命中奪旗

使用 roomConfig('GS') 與 engineFor('GS')，與 GM 共用公開視野、G 地圖及移射操作。唯一旗權來源為 flag.carrierId。有效命中造成掉旗後立即由射手取得，事件依序為 flagDropped、flagPickedUp（射手與所在格）。若同回合先拾取，可見兩筆不同角色的拾取。重新計算閒置從零起，移除同一步無效重抽。射擊之前已得分者不再持旗，不發生奪旗。取得後下一步才可計分。主動放旗與無敵不觸發。僅 GS 使用 ctf-v0.8-playtest-6，資料欄位同 v5 但單旗，逐回事件與公開場面必備。舊版仍走各自引擎。研究用 GR、GX、GC 不列為房間規則。
