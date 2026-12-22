# 迴旋鏢亂鬥 · 試玩契約 island-1

[規則與邊界](../docs/boomerang-rules.md) · [遊戲入口](../games/boomerang/index.ts) · [資料型別](../games/boomerang/core/types.ts) · [可執行範例](../games/boomerang/example.ts) · [實測](../games/boomerang/results/README.md)

## 登記與試用

`boomerang`，原創浮島 1v1，單人對本機陪練。45 秒上限，先以迴旋鏢或近戰命中，或讓對手墜落即獲勝。每個瀏覽器各玩一局。此版只定義研發用介面，沒有房間、連線對戰、同步或正式平台 API。

Windows 於庫根目錄使用 Node 22.18 以上、ESM 和既有鎖定依賴。首次安裝執行 `npm.cmd ci`。平時只要執行

```powershell
node games/boomerang/play.mjs
```

瀏覽器開啟 [本機試玩](http://127.0.0.1:4173/)。按 Ctrl+C 關閉。只在可信任的私人區網，先關閉本機版再手動執行下列指令，讓手機開啟主機輸出的同網段網址。

```powershell
node games/boomerang/play.mjs --lan
```

區網模式會監聽所有 IPv4 網卡的 4173，只提供本遊戲建置檔，沒有身分驗證。請勿在公用網路使用。無須改動防火牆，若網路隔離則改用本機。兩種啟動方式都先用 Vite 在記憶體打包，遊戲本身不依賴網路。需要獨立靜態輸出時執行 `node games/boomerang/play.mjs --build`，輸出在遊戲目錄的 `dist/`。以 HTTP 相對路徑載入，支援 iframe。[素材說明](../games/boomerang/assets/CREDITS.md)。

- 選單有對戰、投擲、格擋、衝刺三處練習起點。切換起點或對手會重置。格擋預設固定投擲，其他練習預設靜止。右上角可重置、暫停、開啟操作設定。設定有四分之一速、逐步、碰撞圓、最近 60 刻軌跡和重綁，預設關閉偵錯。
- 鍵鼠用 WASD 移動、滑鼠瞄準，左鍵投擲或站定召回，右鍵揮砍或踢，Space 沿移動方向衝刺，無移動時依瞄準方向。按住 Q 可單獨指定方向，放開衝刺。Esc 取消指定與緩衝。設定裡點選一項再按鍵或滑鼠鍵，已用的鍵互換。
- 觸控左手搖桿、右手三鍵各自追蹤。點按取敵方當前位置，衝刺優先用移動方向。拖曳 10～80 CSS px 自由瞄準，超過 80 px 放手取消。右手同時只接受一個招式。按下時決定種類，放手不會把投擲變成召回。圓圈、菱形、叉號分別代表安全、修正和墜落。超出畫面的落點圖示會夾在場邊。
- 點「開始對戰」才推進。失焦與切到背景自動暫停，視窗縮放清除操作，恢復時取消待發指令。離開頁面不判負，無伺服器代打或重連。重開釋放上一局的狀態、輸入、軌跡與 AI，保留該頁暫時的按鍵與顯示偏好。無儲存、遙測或對外請求。

## 核心與時序

只需 `index.ts`、`core/*.ts` 和 `bot.ts`，以相對 .ts 匯入，無相依套件、計時器、DOM 或 I/O。由呼叫端持有完整狀態，每刻依下表操作。

| 匯出 | 使用方式 |
| --- | --- |
| `gameInfo`、`settings` | 遊戲資料及固定版本參數，視為唯讀。版本、設定、起點、種子與正規化操作一致才能比對回放 |
| `createState(seed, start = 'duel')` | 種子 0～4294967295 整數，起點 duel、throw、block、dash。錯誤拋例外。初始 tick 0，A、B 分屬隊伍 1、2。地形固定，核心不抽亂數 |
| `snapshot(state)`、`view(state, self)` | 獨立複本。快照只有 tick、players、result。視野為 self、world。不可下發完整狀態、種子、緩衝、回溯路徑、AI 記憶與回放 |
| `player(world, id)`、`other(id)` | 依受信席位 A 或 B 取角色或另一席。禁止外部指定任意席位 |
| `canStart(fighter, kind)` | 檢查下一刻能否立即出招。動作期間可傳緩衝請求，仍由核心判斷。移動時召回無效 |
| `createBot(strategySeed, mode = 'sparring')` | 每席每局新建一次，只傳該席視野，每刻一次。陪練每 10 刻決策，延後 5 刻執行，瞄準有種子誤差，移動前檢查煞停。still 靜止，fixed 沿固定水平線每 120 刻嘗試投擲。第三參數 false 可再現煞車調整前的對照組 |
| `normalizeFrame(value)`、`step(state, input?)` | 以同一快照收齊兩席輸入，一次結算一刻，回傳新 state、公開 events 和完整正規化 frame。終局不再推進。勿在渲染或重送時重跑 AI |
| `preview(pos, dir, tick)` | 用非零方向預覽一次新衝刺，回傳 path、pos 與 how（safe、fix、fall）。場地查詢有 bounds、warning、ground |
| `result(state)` | 進行中 null，終局含 winner（平手 null）、reason、逐人 deaths。原因為 out、back、slash、kick、fall、collapse，另有 double、time |
| `replay(record)` | 從 version、seed、start、frames 重算完整 state 與逐刻 events。版本錯、超長、終局後多餘動作拋例外。接受局中紀錄，重算不證明輸入來源 |

每席送 `{ move?, aim?, action?: { kind, dir }, cancel? }`，向量是有限數字 `{x,y}`，移動長度上限 1，方向不得為零。忽略無效欄位、過大向量（長度超過一百萬）、未知席位與非有限值。省略者停止主動移動，不新增操作。招式為 throw、recall、slash、kick、dash。每次按下只送一次，cancel 優先。待發招至多保留 7 刻。畫面時間只用於決定補跑多少個 60 Hz 固定步，單幀最多累計 250 ms，慢裝置可能慢於實時。

按事件順序呈現。warning、shrink 提示場地，action、launch、land 表示出招、離手和落地，parry 的 id 為防守者，push 為踢擊者，wall、catch、pickup、recalled、interrupt 為武器主人。death 含死因，end 給終局。多個同刻事件以最後快照校正，完整次序見規則。

## 最小範例與檢查

```powershell
node games/boomerang/example.ts
node_modules/.bin/vitest.cmd run games/boomerang
node games/boomerang/play.mjs --check
```

範例以種子 42 在投擲位置對靜止目標出手，預期重播印出 `39 A out`。最後一行在本機暫時提供[瀏覽器測試](http://127.0.0.1:4174/tests/smoke.html)，保持分頁在前景直至「全部通過」。測試以 iframe 合成 PointerEvent 和鍵盤事件，無法涵蓋真實裝置的手掌誤觸、系統手勢或網路隔離。此入口不打包進預設遊戲。

部署不變。沒有新增正式服務、環境變數、秘密或執行期寫檔。未測共享 512 MB 下的多房容量。
