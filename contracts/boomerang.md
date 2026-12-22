# 迴旋鏢亂鬥 · 試玩契約 island-1

[規則與邊界](../docs/boomerang-rules.md) · [遊戲入口](../games/boomerang/index.ts) · [資料型別](../games/boomerang/core/types.ts) · [可執行範例](../games/boomerang/example.ts) · [實測](../games/boomerang/results/README.md)

## 登記與試用

`boomerang`，原創浮島 1v1，單人對本機陪練。45 秒上限，先以迴旋鏢或近戰命中，或讓對手墜落即獲勝。每個瀏覽器各玩一局。此版只定義研發用介面，沒有房間、連線對戰、同步或正式平台 API。

Windows 於庫根目錄使用 Node 22.18 以上、ESM 和既有鎖定依賴。首次安裝執行 `npm.cmd ci`。平時只要執行

```powershell
node games/boomerang/play.mjs
```

用瀏覽器開啟啟動時列出的本機網址。按 Ctrl+C 關閉。只在可信任的私人區網，先關閉本機版再手動執行下列指令，讓手機開啟主機輸出的同網段網址。

```powershell
node games/boomerang/play.mjs --lan
```

區網模式會監聽所有 IPv4 網卡的 4173，只提供本遊戲建置檔，沒有身分驗證。請勿在公用網路使用。無須改動防火牆，若網路隔離則改用本機。兩種啟動方式都先用 Vite 在記憶體打包，遊戲本身不依賴網路。需要獨立靜態輸出時執行 `node games/boomerang/play.mjs --build`，輸出在遊戲目錄的 `dist/`。以 HTTP 相對路徑載入，支援 iframe。[素材說明](../games/boomerang/assets/CREDITS.md)。

### 開局與控制

- 點「開始對戰」才推進。桌機從右上選起點或開啟設定，手機點右上暫停。切換對手或起點會重置。投擲與衝刺練習預設靜止，格擋練習預設固定投擲。可重開、繼續或在結算後立即再戰。慢放、逐步、碰撞圓與最近 60 刻軌跡預設關閉。
- 手機畫布隨可用視窗或 iframe 調整，保留安全區，無須系統全螢幕。直式把青方出生點轉到下方，螢幕向上對應世界 +x，向右對應 +y。文字保持正立。首次開局短暫顯示提示，暫停選單可重看。
- 左下觸點是移動盤原點，右手同時只追蹤一個招式。位移小於 10 CSS px 時點按朝向對手當前位置，衝刺優先沿移動方向。達到 10 px 時以抬手相對起點的方向出招，僅限制控制點顯示半徑。紅圈內放手才取消這次手勢，移出可恢復。按下時鎖定招式，持鏢狀態變化使該招失效時清掉手勢。
- 投擲虛線從當前位置延伸到折返點或首個撞柱點。折返點超出可視區時以箭頭及實際距離提示。衝刺圓圈、菱形、叉號分別代表安全、修正與墜落。預覽不預測前搖中的移動或對手行動。冷卻環與秒數顯示等待時間，橫條顯示衝刺冷卻。飛行中主鍵停用，落地後可站定召回。待發動作仍由核心判定。
- 桌機預設 WASD 移動、滑鼠瞄準，左鍵投擲或召回，右鍵揮砍或踢擊。左 Shift（`ShiftLeft`）沿移動方向衝刺，靜止時朝滑鼠。按住 Q 指定方向、放開施放，Esc 取消指定與緩衝。設定裡選一項後按鍵或在空白處按滑鼠鍵，衝突時互換。Esc 放棄重綁，「恢復預設」還原全部按鍵。
- 失焦、切到背景或旋轉會暫停，尺寸變化、指標中斷或非正常失去捕捉會清空輸入，舊手勢放開不會出招。離開頁面不判負，無伺服器代打或重連。重開釋放上一局的狀態、輸入、軌跡與 AI，顯示選項只保留在本頁。
- 僅用瀏覽器 localStorage 的 `boomerang.keys.v1` 記住九項按鍵偏好。恢復預設會嘗試移除該項。停用或格式錯誤時採預設，寫入失敗仍可用本頁配置。不儲存身分、戰績或回放，無遙測或對外請求。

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

範例以種子 42 在投擲位置對靜止目標出手，預期重播印出 `39 A out`。最後一行會列出本機瀏覽器測試網址，開啟後保持分頁在前景直至「全部通過」。測試在多種尺寸的 iframe 合成 PointerEvent 和鍵盤事件，檢查地面與角色投影、畫面像素、按鍵範圍、雙指中斷、遠拖、取消、重綁和再戰。此入口不打包進預設遊戲。真機多指、系統手勢、瀏海安全區及區網連入仍需另驗。

部署不變。沒有新增正式服務、環境變數、秘密或執行期寫檔。未測共享 512 MB 下的多房容量。
