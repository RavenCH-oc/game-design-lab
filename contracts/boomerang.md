# 迴旋鏢亂鬥 · 試玩契約 arena-1 · v4

[規則與邊界](../docs/boomerang-rules.md) · [遊戲入口](../games/boomerang/index.ts) · [資料型別](../games/boomerang/core/types.ts) · [可執行範例](../games/boomerang/example.ts) · [island-2 歷史對照](../games/boomerang/trials/island-2/README.md) · [舊版研究](../games/boomerang/results/README.md)

## 登記與試用

| 欄位 | 試玩值 |
| --- | --- |
| id 與名稱 | `boomerang` · 迴旋鏢亂鬥 |
| 介紹 | 在浮島上閃過去回兩道鏢影，抓準時機反擊，留到最後一刻。 |
| 人數 | 1～4 人。雙人對決或四席自由混戰。單機一人，連線雙人兩位真人，四席支援 1～4 位真人加固定 AI |
| AI 代號 | `easy` 簡單、`normal` 普通、`hard` 困難、`master` 大師。另留 `sparring`、`fixed`、`still` 控制組 |
| 方向 | 直橫皆可，橫式 x 向右、y 向下，直式 x 向上、y 向右。適應 iframe，勿強制全螢幕或鎖方向 |
| 4:3 封面概念 | 晴帆港上方，皮普朝前拋鏢、鉚釘抬臂格擋、焰尾從側面衝刺。以金色弧線框住三人，上方保留標題空間。[1440×1080 無字底圖](../games/boomerang/trials/cast/cover.webp)與[標題安全區及重建說明](../games/boomerang/trials/cast/cover.md) |
| 版本 | 核心 `arena-1`，沿用 `island-3` 雙人戰鬥與歷史回放。訊息 `v=4`，預設 D+，備選 B。60 Hz，45 秒上限 |

[直接試玩與手動驗收](../games/boomerang/README.md) · [雙人與四人測試模式](#雙人與四人測試模式) · [合成測量](../games/boomerang/trials/arena/README.md)。這是記憶體內的研發原型。外部接入只需移植核心與訊息轉接，沒有正式帳號、觀戰或持久化 API。

Windows 可按兩下 [Start.cmd](../games/boomerang/Start.cmd)，檢查 Node.js 22.18 以上與鎖定套件，缺少時由 npm.cmd ci 重裝相依套件。預設開本機遊戲及同源連線。手動方式在庫根首次執行 `npm.cmd ci`，之後單機執行

```powershell
node games/boomerang/play.mjs
```

用瀏覽器開啟啟動時列出的本機網址。按 Ctrl+C 關閉。只在可信任的私人區網，先關閉本機版再手動執行下列指令，讓手機開啟主機輸出的同網段網址。

```powershell
node games/boomerang/play.mjs --lan
```

區網模式會監聽所有 IPv4 網卡的 4173，只提供本遊戲建置檔，沒有身分驗證。請勿在公用網路使用。無須改動防火牆，若網路隔離則改用本機。本機版預設使用 4173，若已有程序占用會另選空埠。可用 `--port=0` 主動請求空埠。兩種啟動方式都先用 Vite 在記憶體打包，遊戲本身不依賴網路。需要獨立靜態輸出時執行 `node games/boomerang/play.mjs --build`，輸出在遊戲目錄的 `dist/`。以 HTTP 相對路徑載入，支援 iframe。[素材說明](../games/boomerang/assets/CREDITS.md)。

### 單機開局與控制

- 點「開始對戰」才推進。選角、地圖、玩法和難度可在開戰前更換。從設定可切高畫質、省資源或 2D。切換對手或起點會重置。投擲與衝刺練習預設靜止，格擋練習預設固定投擲。可重開、繼續或在結算後立即再戰。慢放、逐步、碰撞圓與最近 60 刻軌跡預設關閉。
- [單機四席 AI 試驗](../games/boomerang/ai/royale-candidate.ts)預設關閉。局前明確勾選或使用 `?game=royale&level=normal&bots=flank` 後，普通改用繞側開場，四檔在有內坑時檢查尋路折點及預測的每段移動。依初始四席判斷，剩兩席仍可繞坑。對手或地圖沒有不同走法時不顯示選項。雙人、舊陪練、固定投擲、靜止與伺服器均不使用此工廠。連線 Setup、AI 代號、核心動作與回放格式不變。
- 手機畫布隨可用視窗或 iframe 調整，保留安全區，無須系統全螢幕。直式把青方出生點轉到下方，螢幕向上對應世界 +x，向右對應 +y。文字保持正立。首次開局短暫顯示提示，暫停選單可重看。
- 遠近戰對照使用下列預設。退出對照後，局前從手機暫停或桌機設定選擇共用煞車、搖桿靈敏度、近戰和衝刺模式。開始後鎖定至重開或終局。再戰保留選項。預設 C150 急停、標準、近戰按下朝敵、衝刺拖放指定。不同輸入裝置共用同一局物理。
- 左下盤以起觸點為中立，按下不移動，放開立即停止送移動。盤徑通常 130～150 CSS px，行程 R 取 54 px 和盤徑 40.5% 的較小值。位移 d 到 10 px 起步，退到 7 px 回中。移動量為 `clamp((d-7)/(R-7), 0, 1)` 的 1.9、1.45、1.1 次方，依序對應低、標準、高。
- 右手按下鎖定當時的招式。近戰按下朝對手，或切換手動拖放。衝刺拖放，或切換按下快衝。點衝先取有效移動，再看 160 ms 內的方向，最後沿角色朝向。投擲與手動模式以放手相對起點 10 px 為指定方向門檻。左上遠拖仍會施放，紅圈連續停留 180 ms 且圈內放開才取消，離圈重算。失去招式資格立即清除手勢，按下已施放的招式放開不重送。
- 預覽從預估出手點畫出第一處撞柱或折返，超出可視區時以箭頭及距離提示。點投取此點至敵人當下位置的方向，超出最大接觸距離提示「敵超射程」。手動方向不補正。衝刺圓圈、菱形、叉號分別代表安全、修正與墜落。
- 金色持鏢，灰色飛行，藍色可召回，紫色倒數引導，收回亮起、拒絕或中斷標紅。落鏢按下即送一次召回，遮掉原搖桿位移。放開右指也能完成。左指回中再推、換新指推移、再向外推 14 px 或位移變化達 14 px 且轉向至少 30° 可退出。再按主鍵可取消。引導中要求近戰或衝刺時先取消，下一刻送原招，仍受核心冷卻及資格限制。
- 桌機預設 WASD 移動、滑鼠瞄準，左鍵投擲或召回，右鍵揮砍或踢擊。左 Shift（`ShiftLeft`）沿移動方向衝刺，靜止時朝滑鼠。按住 Q 指定方向、放開施放，Esc 取消指定與緩衝。設定裡選一項後按鍵或在空白處按滑鼠鍵，衝突時互換。Esc 放棄重綁，「恢復預設」還原全部按鍵。
- 單機失焦、切到背景或旋轉會暫停，尺寸變化、指標中斷或非正常失去捕捉會清空輸入，舊手勢放開不會出招。離開頁面不判負，無伺服器代打或重連。重開釋放上一局的狀態、輸入、軌跡與 AI，顯示選項只保留在本頁。
- 僅用瀏覽器 localStorage 的 `boomerang.keys.v1` 記住九項按鍵偏好。恢復預設會嘗試移除該項。停用或格式錯誤時採預設，寫入失敗仍可用本頁配置。不寫入身分、戰績或回放，無遙測或對外請求。除錯軌跡開啟時另存最近 60 刻的位置，關閉即清空。
- [單機回看](../games/boomerang/ui/recap.ts)從第 0 刻開始，環狀保存已產出的公開快照與事件，最多 361 個取樣點（6 秒含兩端）。本人出局或全局結束即停收，結算後才能回看。可逐刻、拖曳、¼／½／原速播放。回看另用局內刻數驅動動畫，不重跑核心或 AI，不觸發受擊震動，不累加試玩統計，不寫檔或上傳。回到選角、切連線或另開一局就清除。這份片段不包含種子、待發招、逐刻輸入或 AI 記憶，完整重算仍使用以下核心回放 API。連線與經典入口不啟用片段功能。
- [練習提示](../games/boomerang/ui/practice.ts)只讀本局已結束的公開片段。雙方站定且為固定投擲的第一鏢時，用鏢心進入格擋半徑的首刻減去揮砍持續刻數再加一，推回最早有效起手刻。最晚起手為實際命中刻。結算建議和回看提示不代表當時冷卻已結束或能追加第二刀。選「¼ 慢練」與設定中的「慢放 ×¼」共用開關，練習的速度偏好與其他單機模式分開。速度不寫入回放。
- [局前合成戰例](../games/boomerang/ui/examples.ts)只接受清單內的同源資料。每圖含雙人、四人各一局，另有三場特殊事件。播放前依 [expand](../games/boomerang/record.ts) 展開壓縮輸入，按原版號、地圖、人數與動作重算，核對刻數與終局結果。全局可倒帶，A 席外觀可更換，不改操作。無上傳、外部 URL 或開房功能。

### 試玩統計

單機兩席局在選單展開「本頁試玩統計」，依起點、對手、顯式指定的地圖、實際使用的觸控／鍵鼠／混合／無輸入、煞車、靈敏度、近戰和衝刺模式分組。觸控筆歸觸控。僅保留本頁加總，重開再戰累計，重新載入即清空。未完局重開不計，途中清除則略過進行中一局，改鍵偏好不受影響。以下皆以玩家 A 為主，分母為零顯示「樣本不足」。

| 指標 | 口徑 |
| --- | --- |
| 完成場數、勝率、平均存活 | 完整結算含平手。勝場／完成場數。存活為終局刻數總和／60／完成場數，含獲勝存活到終局的時間 |
| 步行、衝刺、互推、受踢、塌陷 | 各自死因場數／完成場數。依結算先後歸類，早已失足者不因後續互推重複計算 |
| 鬆手後短窗 | 步行墜落中，正規化移動由非零轉零當刻至第 8 刻（含首刻，約 133 ms）的比例。恢復移動、取消清空、衝刺或召回開始會清掉此窗。這是輸入變化的近似值 |
| 投擲命中、撞柱 | 對手因去程或回程出局次數、自己的撞柱落地次數，各除以實際離手次數。尚在前搖不算出手 |
| 手勢取消 | 圈內停滿放開取消／完成的瞄準手勢（含輕點）。失焦、失去捕捉、換招中止與按下即出的技能排除。無法據此判斷誤觸 |
| 召回拒絕、召回中斷 | 拒絕／（開始加明確拒絕），終局尚無決定的請求不計。中斷／開始，含移動、取消、被踢、互推與提前拾回，列出各原因次數 |
| 格擋成功 | 成功擋下的來鏢／實際揮砍，分母含進攻性揮砍 |
| 按下至送招 | 按下至交給下一個模擬步的實際毫秒平均及次數，分招列出。含瞄準、慢放和等待送出，不含引擎緩衝及前搖。未送出不計 |

## 顯示替換

[角色名冊](../games/boomerang/roster.ts)固定 `pip` 皮普、`bolt` 鉚釘、`ember` 焰尾。對戰包的陣容以伺服器原席做索引，本地視角轉換後再畫。席位色、腳圈、武器階段與造型彼此獨立。三款角色都能由 [gallery.html](../games/boomerang/gallery.html) 檢視。實戰以程序化關節搭配逐刻狀態播放，替換契約、武器握點、尺寸及 GLB 可攜性限制詳見[角色說明](../games/boomerang/trials/cast/README.md)。

- 場景與 UI 使用同一次 `draw` 得到的快照、同一個 CSS 畫幅、傾角及相機比例。世界平面 (x, y) 映至 Three.js (x, 0, y)。角色以腳底為錨點，飛鏢沿鏡頭射線抬高，視覺高度不侵入平面判定。遊戲維持 2D 的核心，three 僅由顯示層按需載入。
- [場景](../games/boomerang/scenery/island.mjs)依快照 `mapId` 和 `tick` 建立邊界、實柱、坑口和預警。立柱遮擋角色時上部淡化，參照[場景重建與效能](../games/boomerang/trials/scenery/README.md)。主題裝飾無判定。換島釋放舊資源，畫質切換、離頁及裝置中斷會卸載 3D 畫布。
- `?view=2d` 只切換繪製。經典 `?classic=1` 保留舊圖與雙人介面，可加入四席房。遇到混戰兩者都依實際目標著色，重複角色標原席。精緻版和省電版的特效可關閉，震動須由試玩者自行開啟。

## 核心與時序

只需 `index.ts`、`core/*.ts`、`bot.ts` 和 `ai/*.ts`。以 ESM 相對 .ts 匯入，無第三方依賴、計時器、DOM、I/O 或 Three.js。由呼叫端持有完整狀態，將回傳的狀態、事件與正規化操作視為唯讀，編輯前自行複製。每刻依下表操作。

| 匯出 | 使用方式 |
| --- | --- |
| `gameInfo`、`arenaVersion`、`mapIds`、`getMap`、`settings`、`brakes`、`defaultBrake` | `gameInfo` 保留未指定地圖時的雙人基準。指定版本地圖或四席採 `arenaVersion`。依各房 `mapId` 取唯讀幾何，勿改全域。回放需保留版本、地圖、席數、設定、起點、種子與逐刻動作 |
| `createState(seed, start = 'duel', brake = 'C150', mapId?, count = 2)` | 種子 0～4294967295 整數，起點 duel、throw、block、dash。全局煞車 A48、B90 或 C150，實際減速度取 `brakes[state.brake]`。錯誤拋例外。初始 tick 0，席數 2 或 4，四席只接受 duel，依序為 A、B、C、D 各自成隊。省略地圖的雙人局沿用歷史格式，四人局預設舊圖。地形固定，核心不抽亂數 |
| `snapshot(state)`、`view(state, self)` | 獨立複本。一般快照為 tick、brake、players、result 和可選 mapId。單機試驗依下節帶入 trial、series 或 hitRule。視野為 self、world。不可下發完整狀態、種子、緩衝、回溯路徑、AI 記憶與回放 |
| `player(world, id)`、`other(id)` | 前者依席位取角色，後者只表示對角席 A↔B 或 C↔D。混戰的敵人須從存活者選。伺服器只能使用連線已綁定的席位 |
| `canStart(fighter, kind)` | 檢查下一刻能否立即出招。動作期間可傳緩衝請求，仍由核心判斷。移動時召回無效 |
| `createBot(strategySeed, mode = 'sparring')` | 每席每局新建一次，只傳該席視野，存活時每刻一次。四檔見 [AI 實驗](../games/boomerang/trials/ai/README.md)。舊陪練每 10 刻決策，延後 5 刻執行，瞄準有種子誤差，移動前檢查煞停。still 靜止，fixed 沿固定水平線每 120 刻嘗試投擲。第三參數 false 關閉煞停檢查，限舊版研究重現 |
| `normalizeFrame(value, seats = 2)`、`step(state, input?, leaving = [])` | 同一刻先收齊各席輸入，再推進一次，回傳新 state、公開 events 和完整正規化 frame。混戰的離席只用權威第三參數，玩家輸入不接受代入離席。終局不再推進。勿在渲染或重送時重跑 AI |
| `preview(pos, dir, tick, mapId?)` | 用非零方向預覽一次新衝刺，回傳 path、pos 與 how（safe、fix、fall）。`bounds(tick)` 取現有邊界，`warning(tick)` 取預警中的下一段。`ground(pos, bounds(tick), mapId)` 只查外緣和坑口，完整可站判定另須距柱心至少 1.31 m，見 [canStand](../games/boomerang/core/recovery.ts) |
| `launchPreview(fighter, move, tick, brake, mapId?)` | 傳入正規化移動向量，靜止傳零。回傳 pos、fall。沿用當前輸入與場地，含等待現有近戰或衝刺、前搖剩餘刻數與滑牆。忽略敵人、未來改向及緩衝過期。進行中的衝刺只從當前公開位置重建剩餘路徑 |
| `result(state)` | 進行中 null，終局含 winner（平手 null）、reason、所有已淘汰者的 deaths。原因為 out、back、slash、kick、fall、collapse、leave，另有 double（雙人同刻雙殺或混戰全滅）、time（超時平手）。混戰有勝者時 reason 取終局當刻優先度最高的死因。deaths 依原席排序，個人死因查該席，時序查逐刻事件 |
| `recordReplay(state, frames)` | 呼叫端提供從第 1 刻起按序保存的正規化輸入，每刻一份 `step` 回傳的 frame，含當刻實際離席，長度需等於 tick。產生帶版本、種子、起點及對應設定的回放 |
| `replay(record)` | 從回放重算完整 state 與逐刻 events。第 `t` 刻對應 `record.frames[t-1]` 和 `replay(record).events[t-1]`，從第 1 刻開始。版本或檔位錯、新格式地圖、席位或正規化資料不符、超長、終局後多餘動作拋例外。接受局中紀錄，重算不證明輸入來源 |
| `replayTimeline(record)` | 與 `replay` 共用版本及動作檢查。回傳逐刻的 `{view: Snapshot, events: Event[]}[]`，索引即局內刻數，含第 0 刻及空事件。需要全局快照時才配置 |

原 `settings.pickup` 拆為兩項。剛落地與縮圈時先按 `settings.shoreReach`（0.64 m）檢查最近可站點，超距仍沿原路徑彈回，下一刻起才可拾。地面光圈與主人自動拾取改用 `settings.groundPickup`（0.85 m，含等號）。中心連線受實柱遮斷時不可拾，坑與外緣不擋。兩項距離比較容差均為 10⁻⁹ m。衝刺途中仍可拾取，飛行接鏢及召回條件不變。

回放按 `version` 分派，保留原版本寫回。四席手動逐刻重算須用 `step(state, frame, frame.leaving)`。`normalizeFrame(frame, 4)` 和只傳兩個參數的 `step(state, frame)` 都會忽略操作物件上的離席名單。建議直接用 `replay` 或 `replayTimeline`，後者的 `timeline[t]` 同時含第 `t` 刻結束後的公開快照和該刻事件，`timeline[0]` 為初態。顯示和手勢設定不進回放，核心只讀正規化後的動作。

| 版本 | 紀錄 | 地面拾取與落點 |
| --- | --- | --- |
| `arena-1` | `{ version, brake, seed, start, mapId, seats, frames }`，四人必有 C、D 輸入。角色外觀和 AI 程式不影響重播 | 0.85 m，使用當局柱與岸距 0.64 m |
| `flight-1` | 明示的單機雙人試驗，欄位同 `arena-1` 並加 `trial`，固定 `seats:2`。只允許 A、B 操作，禁止離席 | 與 `arena-1` 相同 |
| `island-3` | `{ version, brake, seed, start, frames }`，預設 C150 也必填檔位 | 0.85 m，檢查實柱，岸距 0.64 m |
| `island-2` | 同欄位，必填原檔位 | 0.64 m，含原容差與岸邊修正 |
| `island-1` | `{ version, seed, start, frames }`，禁止附加 brake，固定 A48 | 直接比較 0.64 m，不補岸，沿用原事件 |

每席送 `{ move?, aim?, action?: { kind, dir }, cancel? }`，向量是有限數字 `{x,y}`，移動長度上限 1，方向不得為零。忽略無效欄位、過大向量（長度超過一百萬）、未知席位與非有限值。省略者停止主動移動，不新增操作。招式為 throw、recall、slash、kick、dash。每次按下只送一次，cancel 優先。待發招至多保留 7 刻。畫面時間只用於決定補跑多少個 60 Hz 固定步，單幀最多累計 250 ms，慢裝置可能慢於實時。

按事件順序呈現。`warning`、`shrink` 提示場地。第一個 `warning` 事件的 `tick` 是開始預警的 1080，`warning(1080)?.tick` 則是實際塌陷的 1200。action、launch、land 表示出招、離手和落地，parry 的 id 為防守者，push 為踢擊者，wall、catch、pickup、recalled、interrupt 為武器主人。death 含死因，end 給終局。多個同刻事件以最後快照校正，完整次序見規則。

自 `island-2` 起沿用以下公開事件與欄位。

- `shore` 給鏢主 id 與 path，從原落點沿折線到可站岸點。狀態已在終點，試玩畫面沿路徑播放 12 刻短彈回，後續拾回以最新狀態為準。
- `recallRejected` 帶 moving、occupied、unavailable、expired 或 canceled 原因。`interrupt` 帶 move、cancel、body、kick 或 pickup。介面佇列已占用而未進核心的召回，由試玩頁就地回報。
- `death` 在 cause 為 fall 時補 `fallKind`（walk、dash、body）。原結果結構不變。

## 最小範例與檢查

```powershell
node games/boomerang/example.ts
node games/boomerang/replay.mjs --events games/boomerang/trials/arena/replay-kick.json
node_modules/.bin/vitest.cmd run games/boomerang
node games/boomerang/play.mjs --check
```

範例以種子 42 在投擲位置對靜止目標出手，預期重播印出 `39 A out`。最後一行會列出本機瀏覽器測試網址，開啟後保持分頁在前景直至「全部通過」。測試在多種尺寸的 iframe 合成 PointerEvent 和鍵盤事件，檢查地面與角色投影、畫面像素、按鍵範圍、雙指中斷、遠拖、取消、重綁和再戰。此入口不打包進預設遊戲。真機多指、系統手勢、瀏海安全區及區網連入仍需另驗。

[資源量測](../games/boomerang/trials/arena/README.md)只涵蓋本機合成負載。共享 512 MB 的部署容量未驗證。遊戲執行期可唯讀，無新增正式服務、環境變數、秘密、對外連線或寫檔。

## 雙人與四人測試模式

Windows 在庫根執行 `node games/boomerang/play.mjs --online`。預設 IPv4 loopback 4173，可信私人區網才另加 `--lan`，區網 HTTP 沒有加密。只分享臨時入場密碼給對手。各端按連線入口並輸入同一密碼，房主建房，其餘真人輸入六碼房號加入。所有真人按準備。開局後可按 HUD 查看狀態。結算後同意再戰或返回單機。Ctrl+C 關閉，重啟更換密碼。重連寬限預設 10 秒，可另加 `--reconnect=30`。只玩單機可去掉 `--online`。測試不需身分整合，沒有正式部署變更。

只供本遊戲記憶體建置檔，原始碼、目錄、測試入口不開放。相對資源與同源 socket，依頁面協定切換 WS/WSS，接受根路徑與 /.proxy/。入場前頁面與 WS 握手可達，密碼只保護房間。一般啟動最多 48 TCP、12 WS、6 房，60 秒固定窗內累積 12 次失敗會擋新入場，未登入 2 秒斷線。每連線每秒固定窗最多 75 則、其中非輸入最多 8 則，文字訊息上限 1024 bytes，送出積壓過大斷線。使用鎖定版 ws，限制不能消除套件的記憶體耗盡風險。只供短時測試，不作常駐公開服務。

四人房由房主選「四人」與真人數、AI 檔位。真人依序占用前幾席，AI 在建房時即確定，不用等候或代替離線玩家。全部真人同意才開始。局中禁止新席和外部觀戰。四席留在房中的淘汰者只能跟看。有人離席時，其餘存活者繼續，終局後重新建房。

### 訊息與權威

- [protocol.ts](../games/boomerang/protocol.ts) 使用 JSON `v=4`。`encode` 支援雙向，`decode` 只驗證客戶端發出的 `Request`。伺服器回應另按 `Response` 解析並核對版本，參考 [onmessage](../games/boomerang/ui/online.ts)。`protocol.ts` 的 `Mode` 是同步模式，`index.ts` 匯出的同名型別是 AI 策略。
- `enter` 帶 password，首次可附 actor。只有建房可帶 `setup`，提供時 `mapId`、`seats`、`humans`、`level` 均必填，即使全為真人也要提供難度。雙人限兩位真人，四席允許一至四位。省略 `setup` 時使用 `harbor-1`、雙真人、`normal`。加入時帶 room，回原席另加 token 且不附 actor。seat 只回該連線，token 僅留當前頁面記憶體，重新綁定即輪替並使舊連線失效。ready 附目前 match 及 revision，開局及再戰換新 match，再戰同時更換種子。每席獨立序號，input 只含 match、seq、tick（最近看見的伺服器刻）及 input。拒絕外加席位、非法欄位、非有限值、向量超長、重複或倒退序號、跨局、未來及落後逾 30 刻的輸入。
- [房間](../games/boomerang/room.ts)每刻從存活各席取至多一筆一起 step。各席最多排 4 筆，相鄰純移動保留最新值。單次招式和取消立即送出，依序在下一可用刻消費一次，出隊再檢過期。移動和面向目標 30 Hz，以畫面幀為上限，沿用最多 9 刻後中立。無追溯改判。只有房內暫留當局正規化 frame，終局凍結，再戰或清房丟棄。
- world 帶 match、phase、自己已處理到的 ack、公開 world.tick 與快照、席位連線和準備狀態、tps、房間 forfeit、事件 cursor。B 每刻一包，其餘每 3 刻一包，事件與席位變更即送。`Update.events` 每項是 `{ id: number, event: Event }`。外層 id 由 1 遞增，內層 `event.id` 若存在才是席位。以 `match` 和外層 id 去重，換局時游標歸零。重連或 sync 取最新完整公開快照和游標，不重播漏掉的動畫。A、B 直接顯示最近快照。斷線規則見[連線試玩](../docs/boomerang-rules.md#雙人與四人連線試玩)。等候和正常終局最多各 120 秒，棄權或已離席的終局保留 15 秒。
- 每次 world 都有 setup、cast、graceMs、departed。候場或結算時用 actor 換自己的造型，房主可用 map 換圖，均附當前 match。結算的 setup、cast 代表下一局，顯示結算場地與角色要讀 world.mapId（省略為舊圖）及 finalCast ?? cast。伺服器對雙席舊圖省略 mapId，維持歷史回放。畫面可用單筆公開更新重建，遺漏的短暫火花無需補播。
- [本席視角](../games/boomerang/ui/perspective.ts)按 A、B、C、D 的索引做互斥或，將自己的席位換成青色 A。B、D 額外半轉世界位置、事件路徑與向量，送出操作時反向轉回。此轉換要求目前五圖的中心對稱性。原始席位由房間保留。
- 主動退出送 leave 與當前 match，另用該 WebSocket 的關閉碼 4100 處理剛換局的競態。房間釋放、原席已被重綁或無法再回原席時服務會用 4101 結束，收到後不重試，清空入房資料並可查看已收到的上局結果與診斷。舊連線與舊局訊息無權踢掉重連者。一般斷線先清除移動，保留原席，房間繼續推進。雙人逾時先結算該刻，有正常勝負就沿用，否則以房間 `forfeit` 判定。純棄權時 `phase` 是 `end`，`forfeit` 是棄權者原席，`world.result` 仍為 `null` 且無核心 `end` 事件。若需在測試中還原房間戰果，須另留 `forfeit`，僅重播核心輸入無法得知棄權。兩者皆標 departed，保留 15 秒結算並禁止再戰。四席以離席動作進核心，若全體真人逾時則清房。
- [服務](../games/boomerang/server.ts)以單調時鐘共用 60 Hz 排程，單輪最多累積 250 ms。HUD 約每秒更新，FPS 為繪圖幀率，TPS 是伺服器上一取樣窗每秒實際步數，開局首窗可能不足一秒。Hz 是含事件的 world 收件率。上下行為每秒 UTF-8 JSON 位元組，不含協定標頭。RTT 是同一遊戲 WS 的 ping 送出至 pong 收到的瀏覽器毫秒差，含排程，抖動取相鄰 RTT 差的絕對值。
- 整合既有連線時轉接[訊息型別](../games/boomerang/protocol.ts)與 [Room](../games/boomerang/room.ts)。外層驗證身分後呼叫 `room.attach(peer, now, token?, actor?)`，成功只回席位。先單獨回該端 `seat` 和換發的 token，再以 `room.publish()` 通知全房。有效的同步請求只送 `room.publish([], seat)`。中斷時呼叫 `room.detach`。
- 候場、對戰、結算都要每秒 60 步呼叫 `room.advance(now)`，`now` 與建房、入席、斷線共用單調時鐘的毫秒時間戳。每步傳入當前時間，不傳間隔。回傳 `false` 就 `room.dispose()` 並移除房間。見[轉接回歸](../games/boomerang/tests/adapter.test.ts)。試玩用 `network` 與臨時密碼只屬本機外殼。量測程式才以 `benchmarkRooms` 放寬房數，試玩命令無此選項。
- 真連線不注入人工延遲。執行 `node games/boomerang/tests/baseline.ts` 重現固定種子 731、雙向 FIFO 對照。0 ms 無干擾，60／100／150／200 ms 各向加 ±12 ms 抖動，第 1 秒起停 250 ms 再排空。合成操作雙方先移動、停頓中投擲、再踢擊，最後 A 向外衝刺。逐刻核對離線快照、事件、回放及勝負。`node games/boomerang/tests/profile.ts` 量本機單行程含兩個自動客戶端，CPU 為行程 CPU 時間除以牆鐘時間，記錄空載、5 秒單房、斷線 10.5 秒後 RSS 和 heapUsed，未強制 GC。不能外推平台容量。

### 同步呈現與診斷

v4 預設 `D+`，不與 v1～v3 混用。伺服器拒絕未知版本與非法格式並斷線，客戶端收到失配版本會離房，請重新載入兩端。房主以 select 傳 match、mode。world 含 mode、revision、elapsed。模式、角色或地圖更改都遞增 revision 並撤銷全部真人準備，包含新席加入時帶入與候場不同的角色。原席重連保留原角色。房間會拒絕過時確認，即使已切回同名模式。開局鎖定，正常終局可選下一局，局後摘要保留上一局模式。elapsed 是從第一步起的房內相對毫秒，精度 0.1 ms。補跑多刻可共用相同排程時間。

試玩頁的[候場操作](../games/boomerang/ui/lobby-actions.ts)按每條連線最近 1,200 ms 計入房、候場、ping 和 sync，合計最多 6 則，後兩者已達 5 則時略過。角色、地圖和模式逐欄等待回覆。準備只對當前版本有效，改版、開局、重連和離場都會清掉舊確認。這是瀏覽器端為短暫突發保留餘量的做法，無法保證傳輸嚴重停頓時不會集中到達。主動離開、持續輸入及出招都不經候場佇列。伺服器限額不變。

- [呈現層](../games/boomerang/ui/presentation.ts)只接收本席視角的公開快照、去重事件、ack 與本席送出的輸入副本。封包 tick、手勢放開時的方向及技能資格繼續讀最新權威狀態。A/B 不改畫面座標。C/D/D+ 以本機單調時鐘和伺服器 tick 建立起始三刻（50 ms）緩衝，最多 16 筆。拒收倒退、替換同刻，不外推。積壓超過六刻時重新對時。停頓逾 200 ms、切背景與恢復、斷線、換局及終局清空，恢復可由完整快照重新開始。
- 僅帶 `?hold=1` 的 D+ 實驗頁在前景連續繪製、斷流 200～320 ms 時短暫留住最後一幀，提示操作仍會送出。新資料立即採用，超時、分頁失焦、真正斷線和終局清空。沒有啟用回滾。
- 兩筆間只混合可通行的位移，同階段去程或回程的鏢須通過柱面檢查。C 不混合停留、落鏢或跨階段位置。D 與 D+ 的飛行交接見下。除 action、warning 以外的事件直接切至權威邊界，避免跨格擋、擊退、落地、接拾、縮圈等跳變。飛鏢離手和結果不預測。
- D 與 D+ 本人從最新公開角色起算，按送出時間差量化為 60 Hz，最多保留 32 筆、重演 30 刻。移動最多沿用九刻，單次招式只用於首刻。ack 僅移除已處理序號，無法證明招式成功。重用核心正規化、動作資格、速度、滑牆與衝刺落地計算。無對手輸入、私有緩衝及完整衝刺路徑，不預判對手推擠或死亡。小位置差在 75 ms 內消退，超過 0.25 m、越障、衝刺狀態不符或事件切段時直接採用重新計算的位置。伺服器不回滾。
- D 保留原本的逐刻位置。D+ 只改本人呈現。以首筆未確認輸入為原點，首刻立即起步，此後按刻內比例混合當前與下一步的預測位置。兩端均未衝刺、距離不超過一刻跑速且連線可通行才混合。已確認且沒有待處理輸入時，從收件位置起連續銜接已確認的移動，下一筆同向純移動抵達本機預測器時用同一套 75 ms 校正接續。不沿用招式，不攔截反向位移。對手與離手鏢共用 C 的公開插值時鐘。
- 每次 paint 只呼叫一次 net.draw。D 與 D+ 的顯示角色、狀態文字、出手小圈與連線、投擲虛線、撞柱與折返、裁切箭頭、衝刺路徑與落點使用同一幀資料。localTick 為最近權威刻加上成功重演的完整刻，遇縮圈停在前一刻，失效時用權威刻。D+ 子刻只改位置。取顯示速度、當前移動、煞車與前搖交給核心預覽。前搖預測完成但未收到離手時保留鎖定方向和零剩餘刻，避免重開九刻預覽。離手、命中和接拾仍等權威。
- [輸入](../games/boomerang/ui/input.ts)的 guides 只讀取當前手勢。視覺滑鼠方向由顯示中心指向滑鼠，視覺點投由顯示出手點指向畫面中的對手。白短線另用當下權威資料算送招方向，兩個單位向量距離大於 0.1 時提示偏差。手動拖曳仍依螢幕位移反投影。真正送出時重新讀最新資料與放手點，原手勢、按鍵、緩衝、按鈕資格與 B、D 席反轉不變。提示不消耗指令，不保證伺服器採用或命中。
- D 與 D+ 的離手鏢使用公開快照間的分數刻和飛行階段 age。只在沒有切段且柱面可通行時，按去程 48 刻、停留 9 刻分段接到公開折返點。回程尾跡採該段位移方向，回程第零刻先指向主人。旋轉按階段時間連續銜接。落地、擊落、接拾與終局立即採用事件邊界。岸邊彈回仍用事件折線，拾取範圍以最終位置為準。
- [診斷](../games/boomerang/ui/diagnostics.ts)只在本頁記憶體加總。即時 HUD 約一秒一窗。局後以該局前景連線期間的實際經過時間算每秒不同 tick 收包、輸入與上下行應用資料量。TPS 依快照間刻數差除以伺服器相對時間差，略過開局零點及斷窗。RTT、相鄰 RTT 絕對差各取中位，最多 128 筆。
- [本人動作紀錄](../games/boomerang/ui/exchange.ts)只供新版連線局後查看。送出取進入 WS 輸入封包的招式，按下至送出包含瞄準。畫面取本人呈現樣本進入動作姿勢或衝刺，含預測與校正，不能保證螢幕實際顯示。收到取依游標去重、轉成本席視角的本人公開事件，刻數沿用該包權威快照。時間為前端觀察時刻相對保留首筆的毫秒，三種來源不能逐筆配對，封包 ack 不代表出招。最多 12 筆，斷線或切到背景會提醒可能漏記。收到本人死亡即停止。正常關房仍可查看，再戰開局、退出或重載清除。沒有新增傳輸或儲存。
- 幀與位置只取有非零移動輸入的前景對戰段。無移動輸入、背景、終局不計，不跨段相減。抵牆仍持續推桿可能造成長停滯，請沿空地直走。每段計相鄰 rAF 繪製前時間差、最長幀、本人中心相鄰畫面位移超過 1 mm 的次數除以有效秒數（至少 0.5 秒），以及連續未達門檻的最長間隔，含起步等待。修正與插值也可產生位置變化，不能換算成權威刻率或螢幕實際刷新率。
- 由方向鍵起動或搖桿離開死區至首次呈現位移為起步延遲，無起始事件時從送出算起。取已觀察到位移的中位數及次數，最多 2048 筆。插值落後為最新已收 tick 與顯示游標之差乘每刻毫秒的幀平均，D 與 D+ 僅指對手，與網路延遲分開計。兩版預測誤差是收件同一時刻校正前位置與依新快照重演後位置的距離，超過 1 mm 計一次，含立即修正。
- 兩版局後另列「原始差」與「校正」。移動期間每次重算基準（收包及 D+ 同向交接，最多 4096 筆）比較前後未套平滑的預測位置，取距離 p95。校正累加上一段偏移按時間已消退的長度及本次立即修正的長度，略過重設及尚未結算的尾段。這是校正器的估計量，遇障繞過偏移時可能與實際畫面不同。
- 「滿速逆移」直接看相鄰畫面沿輸入軸的位移，後退超過 1 mm 才累加幀數與距離。取連續移動逾 300 ms、起始向量長度至少 0.98、向量差至多 0.02、未出招、權威速度投影至少跑速 97%、前方約 0.3 m 無柱的樣本，最多 16384 幀。此篩選僅近似空地直行，遇人或地形請另測。
- 發送與抵達各取移動段內相鄰新 tick 的伺服器排程時間差與瀏覽器收件時間差，單位 ms，含即送事件。前者可辨識排程集中，兩者都受快照節奏影響。幀間隔最多 16384 筆，發送、抵達、預測誤差各最多 4096 筆，保留最早樣本。百分位取排序後第 ceil(n×p) 筆，p95 需 20 筆，p99 需 100 筆，未達或無觀察顯示「樣本不足」或「—」。

[戰鬥提示逐幀對照](../games/boomerang/trials/network/guides.md)、[固定腳本與四模式量測](../games/boomerang/trials/network/README.md)及 [D／D+ 成對實驗](../games/boomerang/trials/network/jitter.md)。在局前下拉選 B 可回到高頻直接顯示。回復時由房主在局前或結算後按「回 A」，各真人重新準備。完全關閉連線則 Ctrl+C 後以原單機指令啟動。

## 單機戰術地形介面

只從 [index.ts](../games/boomerang/index.ts) 的 `createTerrain(seed, id, count, hitRule?)` 建立戰術地形，`seed` 為 0～4294967295 的整數。必須提供人數。第四參數僅四人可用，接受原版 `'drop'`（預設）或命中返程 `'return'`。用 `allTerrainIds` 列出六圖，以 `isTerrainId` 及 `getTerrain(id).seats` 檢查選項。舊 `terrainIds` 保留第一版四圖和順序，`newTerrainIds` 為 `sky-1` 和 `altar-3`。[配置](../games/boomerang/core/layouts.ts) 遞迴凍結，變更碰撞、出生、支援模式或圈形時須換 ID。對戰與決策沿用 `step`、`snapshot`、`view`、`createBot`，不把地形陣列放進快照。

```ts
import { createTerrain, step, recordReplay, replay, bounds } from './games/boomerang/index.ts'

const initial = createTerrain(42, 'castle-1', 2)
const n = step(initial, { A:{ action:{kind:'throw',dir:{x:1,y:0}} } })
const record = recordReplay(n.state, [n.frame])
const { state } = replay(record)
const size = bounds(state.tick, state.mapId)
// state.tick === 1，size.x === 9，size.y === 6，size.cut === 1.9
const original = createTerrain(42, 'bridges-1', 4, 'drop')  // terrain-1
const returning = createTerrain(42, 'bridges-1', 4, 'return')  // terrain-2
const sky = createTerrain(42, 'sky-1', 2)  // terrain-2、S2
```

| 單機回放欄位 | 有效值 |
| --- | --- |
| 共用 | `version`、`seed`、`start:'duel'`、`brake:'C150'`、`mapId`、`seats`、`frames` |
| `terrain-1` 雙人 | `castle-1`、`bridges-1` 或 `altar-1`，`seats:2`，必帶 `series:'S2'` 和 `trial:{radius:0.58,tactics:'original'}`。不帶 `hitRule`。大師用 M0，不儲存模式標籤 |
| `terrain-1` 四人 | 上述三圖或 `outpost-1`，`seats:4`。命中落地，保持原格式，不帶 `hitRule` |
| `terrain-2` 雙人 | 僅 `sky-1`、`altar-3`，與第一版雙人相同的 S2、半徑、策略及欄位 |
| `terrain-2` 四人 | `seats:4`，六圖皆可帶 `hitRule:'return'`。僅 `sky-1`、`altar-3` 的原版帶 `hitRule:'drop'`。不可省略或改用另一版本 |

四人固定 A 0.49 m，無 `series`、`trial` 或主動折返。第二版四人的公開快照包含 `hitRule`。以下欄位和事件只出現在四人命中返程的單機對戰中。

- 去程命中後，同刻公開的 `blade.phase` 為 `back`、`age` 為 0，鏢停在實際接觸點。下一刻依原本回程公式飛行。
- 回程命中後，未被格擋、撞牆、接住或移除的鏢公開 `blade.harmless:true`，直到該鏢停止飛行。後段仍可被格擋，飛行時的 `age` 繼續遞增。AI 不會將無傷回程當成致命來鏢。輸入及回放表頭不得指定 `harmless`。
- `{type:'impact',id,phase,targets}` 於有效命中時送出一次。id 為主人，phase 為接觸前的 `out` 或 `back`，targets 為所有並列受擊席位。之後仍依原順序結算 `death`。同一刻可先有回程命中，再由同一段飛行的剩餘位移產生格擋、撞牆或接住事件。
- 離線比對可提供空的第五參數 `step(state, input, [], undefined, impacts)`，以 `Impact[]` 同樣記錄兩種規則的有效鏢擊。此陣列僅供觀測，原版事件序列與 v4 封包不加入追蹤資料。

兩種人數都禁止離席。每刻保存步進回傳的正規化 frame。壓縮檔用 `ticks`、`changes`、`result` 取代 `frames`，`changes` 索引 0 對應第一刻，沿用 [expand](../games/boomerang/record.ts) 後由核心逐刻驗輸入，讀取端另比對預期刻數和結果。不可跨用一般回放版本、舊地圖、不同人數設定或其他試驗欄位。首頁的[六段雙人及兩段四人合成戰例](../games/boomerang/ui/terrain-example.ts)還會比對圖、種子、終局刻、勝方與死因。一般單機戰果回看仍使用本機最後六秒的快照。

- `FieldId` 是 `MapId | TerrainId`，只用於共用幾何、導航和顯示查詢。`getMap(id)` 以 `'walls' in map` 區分新場地。v4、房間、一般建局及原回放的 `MapId`、`mapIds` 和 `isMapId` 維持舊五圖。不得用 `getMap` 代替協定白名單。
- 以 `bounds(tick,id)`、`warning(tick,id)` 取得當前和預警外框。傳入完整外框給 `ground` 等方法以保留 `cut`。省略 ID 沿用舊規則。`outline(stage)` 依世界座標輸出外框頂點。方坑為開區間矩形，牆由 `{a,b,r}` 表示，a=b 為柱。場地縮小時仍保有全部牆。浮空島的 `holes` 為空，斜岸和中島由 [sky.ts](../games/boomerang/core/sky.ts) 定義。顯示用 `skyFaces(size)`，可站與否由 `canStand(pos,bounds(tick,id),id)` 判斷。縮圖、白模與衝刺沿用同一座標。
- 雙人出生 A 為 `-duel`、B 為 `duel`。四席依 `royale` 取 A(−,−)、B(+,+)、C(−,+)、D(+,−)。尋路仍從當前角色的公開視野取樣，節點圖依地圖版本和當前外框分開，策略、反應和亂數不因場地改檔。

[命中返程與跨島重現](../games/boomerang/trials/return/README.md) · [第一版四圖](../games/boomerang/trials/terrain/README.md) · [規則及支援範圍](../docs/boomerang-rules.md#單機戰術新圖)

## 單機遠近戰對照介面

從 [index.ts](../games/boomerang/index.ts) 匯入 `createSeries(seed, start, mapId, series)`。只建雙人局，規則依[五檔表](../docs/boomerang-rules.md#單機遠近戰對照)與 [series.ts](../games/boomerang/core/series.ts) 逐局解析。S0 等同 `createTrial(seed,start,'C150',mapId,{radius:0.58,tactics:'original'})`，沿用 `flight-1`，僅憑歷史紀錄不能區分相同條件的 S0 和舊 B。S1～S4 用獨立版本。

```ts
const initial = createSeries(42, 'duel', 'aurora-1', 'S2')
const first = step(initial, { A: { action: { kind: 'throw', dir: { x: 1, y: 0 } } } })
let s = first.state
const frames = [first.frame]
while (s.tick < 22) {
  const n = step(s, { A: s.tick === 21 ? { turn: true } : {} })
  frames.push(n.frame)
  s = n.state
}
const record = recordReplay(s, frames)
```

- `series-1` 明列 `series`（S1、S2、S3 或 S4）、`seed`、`start`、`mapId`、`seats:2`、`brake:'C150'`、`trial:{radius:0.58,tactics:'original'}` 與 `frames`。壓縮版以 `ticks`、`result`、`changes` 代替 frames，索引 0 是首刻，先 `expand` 再 `replay`。寫入與重播按逐刻狀態驗證。參數錯配、舊版本帶新欄位、非法折返、死後多餘動作都不能當成合法回放。
- 本機 `LocalInput` 在原 `Input` 上允許 `turn?:true`。只在 S2、S4 的去程年齡 12～47、12～39 各自有效。可帶移動與朝向，無須指定鏢的方向。取消優先，一般招式或未失效的待發招占用該刻時不接受折返。無效請求在即時正規化時移除，不進緩衝。成功才記錄 `{type:'turn',id}`，第 3 刻停留結束時已切到回程年齡 0，下一刻才移動。
- 公開快照帶 `series`。已折返的鏢用 `blade.turnAt` 記下去程飛滿刻數，接回後清除。成功格擋消耗斬殺能力的刀帶 `stance.spent:true`。顯示、公開飛行預測、量測和回看沿用當局參數。策略只預測已知飛行，不預知二按，不主動二按。兩席可用相同動作。
- 新版單人局前預選 S0，3D 用 P2，2D 用 P0。一般模式逐局換種子，同種子模式固定 42。檔位與實際種子在戰鬥、結算和本局回看可見。按 S0 仍鎖定 B、原策略與預設操作。退出對照後可改舊試驗並恢復本頁操作設定。「還原原版」另清除高度、定點並回 A。試驗局不計統計，不寫入網址或偏好。經典、四席、舊核心與 v4 封包沒有折返入口，v4 仍嚴格驗證原 `Input`。連線 D+ 沿用原去程與停留時間。

### S2 大師單機輸入對照

[試玩輸入包裝](../games/boomerang/ui/master.ts)只在新版單人對戰 S2＋大師使用。每次重置由局前選擇建立本局的 B 席包裝，預設 M0。每刻依原種子與同一公開 view 呼叫原 bot 一次。M0 直接送出原結果。M1 只在 `action.kind === 'slash'` 時淺複製輸出並移除 `action`，保留 `move` 和 `aim`，不重抽、不代選。玩家 A 席不經此過濾。世界分歧後，下一刻各自讀取當局公開狀態。

- 模式與攔下的出刀刻數只放在單機試玩端。計數採 `world.tick + 1`，本局倒帶只顯示游標以前含當刻的次數。重賽清零，退出 S2、大師或新版單人對戰即清除。一般統計、偏好、網址和 v4 都不寫入這些欄位。
- 核心仍使用 `series-1` 的 S2 與實際送入的正規化動作，完整與壓縮格式不變。只看回放無法還原 M0／M1 或攔截次數，另查[研究索引](../games/boomerang/trials/master/README.md)。保持格擋的 G 只在測試程序中關閉指定席斬殺，不能當成遊戲回放匯入。
- 局前戰例只載入兩份固定同源合成紀錄，核對 S2、極光台、種子 4001、原生 duel 起點、刻數、結果與勝方。由原核心重算逐刻畫面與判定量測，均以 M0 標示。使用者局前設定和一般戰例不受影響。

## 單機判定實驗介面

從遊戲的 `index.ts` 匯入 `createTrial(seed, start, brake, mapId, trial)`。須提供有效場地和 `{ radius: 0.49 | 0.58 | 0.64, tactics: 'original' | 'commit' }`。回放版本為 `flight-1`，快照的 `trial` 是雙方可見的副本。新版「單人對戰」首次進入的 S0 為 B 0.58 m 加原策略，僅影響該頁的單機雙人試玩。再戰沿用選定檔位，切換模式重設，專項練習從 A 開始。「還原原版」回 A、原策略並清掉定點。A 加原策略仍走 `createState`，舊格式不接受 `trial`。有 `trial` 或定點時不計入統計。同一設定重播用 `recordReplay`、`replay` 或 `replayTimeline`，壓縮紀錄先用 `expand`。重播依據正規化後的逐刻操作，無須重新執行策略。

`createBot` 只在雙人且公開 `trial.tactics` 為 `commit` 時替困難、大師選用候選。一般策略也會按實際傷害界線評估飛鏢。每局各自建立 bot。版本與參數只用於本機，v4 房間、預設 D+、備選 B、網址和已儲存偏好均不帶入試驗。判定組的 B 與連線模式 B 無關。

雙人局可在呼叫端準備空的 `Passage[]`，傳給 `step(state, inputs, [], trace)`。陣列追加每把有效飛行或停留中的鏢之量測，含持有者、階段、首接觸原因、最近點的兩個平面座標、中心距離、界線及本刻比例 `fraction`。最晚只算到首接觸 `until`，無接觸為 1。結果不寫進世界、事件、動作或封包。局後回看限當頁最近六秒，切局清空。[前版資料與驗證](../games/boomerang/trials/duel/README.md)。

新版單機雙人顯示從當局快照取 `trial?.radius ?? radii.A`。未進入高度或遠近戰對照時用同一地面投影畫實戰腳圈，色帶向內收半個筆寬，鏢心取點中心。開「判定」時量尺使用該鏢的 `Passage.center` 與 `Passage.blade`，3D 武器沿同一相機射線抬高。基礎實體輪廓在有量測時暫隱。合成「同線試投」獨立產生逐刻輸入與診斷，不覆蓋原局或改寫舊戰例。[三檔對照、回放及驗證](../games/boomerang/trials/edge/README.md)。

退出遠近戰對照後，[投擲高度比較](../games/boomerang/trials/height/README.md)只在新版單機雙人頁內持有 P 檔。進入時選 P0，鎖定 B、原策略和種子 42。3D 將出手、飛行、界線及本局回看量尺投影到離地 0、0.28 或 0.56 m 的平行平面。滑鼠絕對投擲方向用同一平面反解一次，觸控相對位移不補高度。2D 一律用 0 m。相同正規化動作的世界、事件與量測不變。P 檔不加入網址、偏好、統計、回放格式或房間訊息。舊戰例用原投影。
