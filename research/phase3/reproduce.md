# 第三輪重現與資料索引

在 Windows PowerShell，使用 Node v24.19.0、Git 和研究 clone 既有依賴。研究副本在 `research/phase3/dist/` 建立。建置器核對已保存的輸入雜湊，再從 E+P 引擎副本建立第三輪原型。歷史批次保留其原本的資料格式與種子。

```powershell
Set-Location D:\codex\game-design-lab
node research/phase3/prepare.mjs
node research/phase3/tests.mjs
node research/phase3/batch.mjs explore 8
node research/phase3/batch.mjs formal 10
node research/phase3/stats.mjs
node research/phase3/cases.mjs
node research/phase3/diffs.mjs
.\node_modules\.bin\tsc.cmd -p research/phase3/tsconfig.json
npm.cmd test
npm.cmd run typecheck
```

最後兩個批次參數是 worker 數，CPU 或記憶體不足時可減少。遊戲事件、局面和 SHA-256 可重現，決策耗時會隨機器及平行負載變動。基準與新方案跑同樣的座位。正式測試 571001–571128 用於 Codex 自我，前 64 個種子加跑兩個混合座位及攻擊型自我。任何不符合 P 的種子從四個方案一併排除，並存種子和原因。正式數據是在探索調整完成後量測。

## 一場重播

```powershell
node research/phase3/game.mjs TW 571012 attacker codex
node research/phase3/replay.mjs research/phase3/replays/TW-571012-attacker-codex.jsonl 12
```

第一個指令依 AI 重建完整對局。第二個指令依 JSONL 存好的動作重新結算，核對每回合事件與完整狀態後印出指定回合。不填回合會印終場結果。檔案首行是方案、種子、兩方 AI 與開局快照，後續存每回合雙方動作、當回合事件及完整新狀態。重播檔用於研究和規則驗證，內含私有 RNG，真人玩家只能在遊戲中看到公開戰況。

## 原型與資料

- [核心差異](prototype.patch)及[牆壁選取與投擲路徑](mechanics.ts)。原型資料結構有公開的剩餘可破壞牆、投擲落點及上一投擲者。投擲者標記只在該次落地期間保留，供公開戰術估值。
- [AI 差異](ai.patch)、[評分與攻擊型規則](ai.ts)及[探索調整](exploration-notes.md)。生成修改用 [prepare.mjs](prepare.mjs) 與 [prepare-ai.mjs](prepare-ai.mjs)。
- [固定局面與實際事件](raw/tactics.json)由 [tests.mjs](tests.mjs) 產生。該組包含投擲、碰撞、雙方同步命中牆、下一回合生效、公開路線及相同局面可選動作，並核對第二輪完整對局雜湊。
- [基準逐場資料](raw/formal-EP.jsonl.gz)、[T](raw/formal-T.jsonl.gz)、[W](raw/formal-W.jsonl.gz)、[TW](raw/formal-TW.jsonl.gz)。以 gzip 壓縮 UTF-8 JSON Lines，每行一場。探索檔同格式，名稱為 `explore-<方案>.jsonl.gz`。[保留種子](raw/formal-seeds.json) · [探索種子](raw/explore-seeds.json)
- 每場的 `cycles` 以旗子出現到得分、重抽或終場為單位，`legs` 從撿起到送回、掉落、主動放下或投擲。每筆 `throws` 存投擲者、方向、兩端座標、與兩隊得分區的路程、下一次撿取結果與短期交火。每筆 `walls` 存射手、旗階段、雙方回家和趨近目標距離變化、最短第一步數量、後續經過與射線。無限距離的幾何哨兵為 999。一般隨機地圖的合法回程是連通的。
- `points` 記錄得分、先前比分、得分後至合法候選旗點的平均距離，以及新旗公布後的實際距離與 HP。追擊取每分前五回合。Bot 在先前回合只看得到候選位置。`quiet` 記錄所有冷場段的長度。`repeats` 以公共戰術狀態及剩餘可破壞牆辨識重訪。
- [統計與交互作用](tables.md)使用 [stats.mjs](stats.mjs)，逐局以同種子配對，混合組的兩個座位共同重抽。由 [cases.mjs](cases.mjs) 核對樣本、產生[案例索引](case-index.md)與指定回放。
