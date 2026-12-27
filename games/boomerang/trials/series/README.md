# 遠近戰五檔試玩

[局前操作](../../README.md#五檔遠近戰試玩) · [規則與時序](../../../../docs/boomerang-rules.md#單機遠近戰對照) · [本機紀錄](../../../../contracts/boomerang.md#單機遠近戰對照介面)

要回答的問題是「哪個版本讓我更願意投鏢，又能看懂並反制對手的來鏢？」先打 S0 和 S2，同一條線試一次自然返回、一次提前折返。再把 S3、S1 各自與 S0 比，最後試 S4。這批短局只找出機制差異與反例，五檔仍待真人選擇。

| 對照 | 觀察 | 反例與限制 |
| --- | --- | --- |
| S1 與 S0 | 4 m 靜止直投早 3 刻命中 | 困難保留組的腳本去程命中從 4/16 降到 0/16。探索組兩者都是 0/16。速度不能保證命中 |
| S2 按與不按 | 13 m 對大師，保留組每局平均無鏢從 93 降至 31 刻 | 這 4 對最終都被大師去程擊中。近距離又可能在二按開放前已被擋 |
| S3 與 S0 | 大師保留組成功格擋各 8 次，同刀擋斬從 8 次降至 0 次 | 斬殺總數仍各 14 次。種子 502 的第一刀擋下後，下一刀照樣能殺 |
| S4 與各單項 | 13 m 對大師，保留組二按使每局平均無鏢從 85 降至 34 刻。4 m 對困難，二按有兩次回程命中 | 種子 503 的兩席都改為吃到對手回程。S4 同時變動三項，不能靠 S4 與 S0 推定個別原因 |

## 試玩畫面

[桌機局前](series-panel-1280.webp) · [桌機可折返](series-open-1280.webp) · [觸控局前](series-panel-360.webp) · [觸控二按](series-open-360.webp) · [回看與判定](series-review-360.webp) · [S4 轉 2D](series-flat-360.webp)

桌機 Chrome 1280×720 使用滑鼠、重綁的鍵盤投擲鍵與按住測試，360×740 使用模擬觸控。各自以兩種難度試五檔，檢查計時器下方檔位、種子、再戰、回看、退出和還原。另在 S4 失去 WebGL 後以 2D P0 完成折返，觸控版再轉橫向。測試控制瀏覽器幀時鐘，不代表真機時延。真人二按是否順手、真手機多指、效能和反制難度仍待實測。

## 先固定核心測例

- [逐刻測試](../../tests/series.test.ts)以極光台 4 m 靜止中心線換邊。首刻朝對手投擲，S0／S2／S3 第 27 刻命中，S1／S4 第 24 刻命中。另以空線逐刻驗證線性中點速度、7.2 m 射程、停留、回程及公開預測。
- 投手站定，對手首刻正面衝刺、第 9 刻揮砍。第 11 刻各檔都擋下，投手拾回。S0／S1／S2 同刀斬殺。S3／S4 保留姿態至第 15 刻結束，至第 36 刻才可出下一刀。另測先撞柱、回程格擋、換邊、陣列順序與未格擋雙殺。
- S2／S4 雙席驗證第 11／12 飛行刻、末刻、同刻兩人折返、招式占用、過早、連按、取消、三刻無傷、移動導回、命中後、被擋、落地與原召回。原策略 AI 公開預測使用實際去程和已發生的折返，**沒有主動二按決策**。
- [前版比對](../../tests/series-parity.ts)直接讀取 `7d0a0be8752d9f4f1d99fbf565d869e797941e43` 舊核心。56 份原回放涵蓋 island-1、island-2、arena-1、flight-1，共 8,849 刻、834 個事件，逐刻公開狀態、事件及最終狀態一致。另以四起點、三圖的舊 B 和 S0 直接比對 501 刻，含正規化輸入與量測。

## 短局方法與資料

[腳本](../../tests/series-study.ts) · 探索 [逐局](explore/rows.jsonl)／[彙總](explore/summary.json) · 保留 [逐局](holdout/rows.jsonl)／[彙總](holdout/summary.json)

固定極光台 `aurora-1`、B 0.58 m、C150、原策略。畫面試玩採 P2，無畫面短局直接給世界方向。探索 102、103，保留 502、503。每顆種子各換 A／B 席，困難、大師分開，AI 種子為 `Math.imul(seed,2654435761)`。每局最多 180 刻（3 秒），到時未決不算平手。換邊和重用種子具相依性。

1. 每檔同樣跑原生 `block` 4 m 起點的五腳本。straight 首刻直投，late 站定等 24 刻，strafe 側移 24 刻，兩者第 25 刻若可投就朝對手投。rush 逼近，距離大於 1.9 且不超過 4.2 m 時可衝就衝，1.8 m 內可斬就斬。bend 首刻投，第 19～61 刻側移。共同組每種難度每檔 20 局。
2. S2、S4 各加 turn 與 bend 配對，唯一指令差異是第 22 刻合法才二按。探索發現大師在開放前便擋下，保留這些失去機會的局。另加同圖原生 `duel` 13 m 站定直投 far／farTurn，只差同刻二按。補足可操作樣本後，沿用同一套條件跑保留組，未調整參數。
3. 每組 200 局共同腳本、16 局近距離二按條件、32 局遠距離配對。每組 32 次預定二按有 24 次成立，4 m 困難 8/8、大師 0/8，13 m 各 8/8。兩組共 496 局，非法動作 0，完整與壓縮各重播 496 次，事件與最終狀態差異 0。AI 主動二按 0 次。

### 保留組共同腳本

每列 20 局，**每格左右依序為腳本／AI**。投為實際離手。去、回為各段實際接觸命中。擋為成功格擋，擋斬為同一刀先擋後殺，包含在斬殺內。無鏢為每刻結束時未持鏢的總刻數，會受局長影響。斬、踢按造成的死亡計，雙殺各記一次。末欄為兩席共用總刻數與未決局數。

| 難度 | 檔 | 投 | 去 | 回 | 擋 | 擋斬 | 無鏢 | 斬 | 踢 | 總刻／未決 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 困難 | S0 | 16/12 | 4/10 | 0/0 | 0/0 | 0/0 | 500/486 | 4/4 | 0/0 | 992/2 |
| 困難 | S1 | 16/12 | 0/10 | 0/0 | 0/0 | 0/0 | 556/320 | 4/8 | 0/2 | 920/0 |
| 困難 | S2 | 16/12 | 4/10 | 0/0 | 0/0 | 0/0 | 500/486 | 4/4 | 0/0 | 992/2 |
| 困難 | S3 | 16/12 | 4/10 | 0/0 | 0/0 | 0/0 | 500/486 | 4/4 | 0/0 | 992/2 |
| 困難 | S4 | 16/12 | 0/10 | 0/0 | 0/0 | 0/0 | 556/320 | 4/8 | 0/2 | 920/0 |
| 大師 | S0 | 14/8 | 0/6 | 0/0 | 0/8 | 0/8 | 188/204 | 4/14 | 0/0 | 538/0 |
| 大師 | S1 | 12/8 | 0/6 | 0/0 | 0/8 | 0/8 | 186/190 | 4/14 | 0/0 | 530/0 |
| 大師 | S2 | 14/8 | 0/6 | 0/0 | 0/8 | 0/8 | 188/204 | 4/14 | 0/0 | 538/0 |
| 大師 | S3 | 14/8 | 0/6 | 0/0 | 0/8 | 0/0 | 412/204 | 4/14 | 0/0 | 762/0 |
| 大師 | S4 | 12/8 | 0/6 | 0/0 | 0/8 | 0/0 | 410/190 | 4/14 | 0/0 | 754/0 |

彙總檔的 common 包含 bend，另列 bend 只為配對，不重複計入總數。turn、far、farTurn 分列相同指標。S2 在共同組沒有二按，結果與 S0 一致。

### 按固定順序保留的回放

每組取第一對確實二按的近、遠距離樣本，以及第一對 S0 同刀擋斬、S3 失去同刀斬殺但仍由 AI 勝出的樣本。探索用 102、保留用 502，腳本皆在 A 席。完整失敗及未決局可按逐局檔的條件重跑。

- 保留組困難 S2 近距離[不按](holdout/close-natural.json)第 23 刻去程中，[二按](holdout/close-turn.json)第 25 刻回程中。對應[探索不按](explore/close-natural.json)與[探索二按](explore/close-turn.json)都落敗。保留種子 503 的 S2 不按到上限未決，二按反而第 104 刻被回程擊中。
- 同樣的困難 S2 遠距離[不按](holdout/far-natural.json)與[二按](holdout/far-turn.json)都輸給對手去程。[探索不按](explore/far-natural.json)與[探索二按](explore/far-turn.json)也一樣。
- 大師第 14 刻擋下。[S0](holdout/parry-S0.json)第 16 刻被同刀斬殺，[S3](holdout/parry-S3.json)延至第 44 刻被下一刀斬殺。[探索 S0](explore/parry-S0.json)與[探索 S3](explore/parry-S3.json)可對照。

## 在完整專案根目錄重現

使用 Node.js 22.18.0 以上相容版本及鎖定依賴。前版比對須有上述 Git 物件。瀏覽器測試使用 Chrome 或 Edge，在本機建立臨時服務並關閉。`--smoke` 會實際以 `play.mjs --check` 執行網頁測試。兩次 WS 分別從歷史高度 P2 與 S4 入房。資料重跑輸出至 `games/boomerang/trials/arena/build/series/`，不覆寫本頁證據。

```powershell
npm.cmd test
npm.cmd run typecheck
node games/boomerang/play.mjs --build
node games/boomerang/tests/series-parity.ts
node games/boomerang/tests/series-study.ts explore
node games/boomerang/tests/series-study.ts holdout
node games/boomerang/replay.mjs --events games/boomerang/trials/series/holdout/close-turn.json
node games/boomerang/tests/browser-series.mjs
node games/boomerang/tests/browser-height.mjs
node games/boomerang/tests/browser-duel.mjs
node games/boomerang/tests/browser.mjs --online --duel-only --stable --lab-entry
node games/boomerang/tests/browser.mjs --online --duel-only --stable --series-entry
node games/boomerang/tests/browser.mjs --smoke --panel --layout --practice --examples --review
```
