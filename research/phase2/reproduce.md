# 重現第二輪研究

Windows PowerShell，Node v24.19.0。從研發庫根目錄執行。所有本輪可重建的檔案位於 `research/phase2/`。建置器以 baseline-inputs.json 核對遷入的 v0.8 來源與研究補丁。

## 完整重現

```powershell
Set-Location D:\codex\game-design-lab

node research/phase2/prepare.mjs
node research/phase2/check.mjs
node research/phase2/batch.mjs explore A,B,C,E,AP,CP,EP 8
node research/phase2/batch.mjs control A,C,E 4
node research/phase2/batch.mjs formal A,B,C,E,AP,CP,EP 9
node research/phase2/batch.mjs confirm CP,EP 9
node research/phase2/tactics.mjs
node research/phase2/audit.mjs
node research/phase2/tables.mjs

npm.cmd test
npm.cmd run typecheck
.\node_modules\.bin\tsc.cmd -p research/phase2/tsconfig.json
```

研究對戰只需要 Node 與 Git。最後三項使用原 clone 的 lockfile 依賴；首次缺少 `node_modules` 時在此 clone 執行 `npm.cmd ci`。批次寫入同名第二輪結果。減少最後一個數字可以降低並行度。遊戲事件與雜湊可重現，實際決策耗時受機器負載影響。原始檔包含耗時，因此壓縮檔本身無須逐位元相同。

## 看一場，或追蹤一面旗

```powershell
node research/phase2/game.mjs EP 271075 codex codex
Get-Content -Encoding utf8 research/phase2/replays/EP-original-271075-codex-codex.jsonl | Select-Object -Skip 72 -First 5

node --input-type=module -e "import {read} from './research/phase2/metrics.mjs'; const r=read('formal-EP-original').find(r=>r.seed===271075 && r.a==='codex' && r.b==='codex'); console.dir(r.cycles,{depth:6});"

# 最後一個參數選用修正版，產生另一個重播檔
node research/phase2/game.mjs CP 371001 codex codex fixed
```

## 檔案與原型差異

| 檔案 | 內容 |
|---|---|
| [design.json](design.json) | 已固定的方案、種子範圍、冷場門檻、成對重抽次數、控制組門檻。控制組並未達到強制擴驗門檻；因 C 的估計不確定及 E 有小幅差別，仍執行預留的 confirm，以檢查兩個候選是否改變取捨。 |
| [prepare.mjs](prepare.mjs)、[第一輪 B.patch](../B.patch) | 從同一 v0.8 核心建立隔離副本。A 與 C 共用四向核心，B 與 E 共用第一輪八向射擊核心。本輪 E 相對 B 唯一規則參數差異是 `shootRange: 3 → 2`。既有 `rangeInDirection` 用 `max(1, r−1)` 得到斜射 1→1→1；動作驗證、攻擊型瞄準與預測、Codex 射線表、對手模型及搜尋都讀此幾何。各案設定在 [game.mjs](game.mjs)。 |
| [P 修改](patches/straightP.patch)、[routes.ts](routes.ts) | 將 P 候選加在公開地圖，核心抽樣和 Codex 隱藏旗位平均使用同一清單。地圖、旗位不依 AI 或私有 RNG 計算。路線用拆點容量及兩次最小費用增廣求解；起點與合法得分終點可共用，中途不可共用。公開候選必須至少兩格；不適用地圖由批次記錄與排除。 |
| [過熱修正](patches/straightFix.patch) | 單一評分條件，僅改 `defender.overheated` 時的下一步射線成本。 |
| [batch.mjs](batch.mjs)、[game.mjs](game.mjs) | 固定座位與種子、worker 排程、每場重建 bot、按事件建立旗週期及持有紀錄。 |
| [check.mjs](check.mjs)、[audit.mjs](audit.mjs) | E、P、攻擊型預判、Codex 候選與公開推演、v0.8 同步與過熱、舊重播雜湊。另按圖獨立檢查刪除中途格、路線端點、移動邊、樣本數與換隊，重播代表性案例。 |
| [metrics.mjs](metrics.mjs)、[tables.mjs](tables.mjs) | 指標、分母、觀察窗、分層、成對種子區間和差中差。 |
| [tactics.mjs](tactics.mjs)、[raw/tactics.json](raw/tactics.json) | 使用原 AI 歷史，在兩個固定局面選擇不同合法動作，記錄首回合及後續五回合。 |

## 原始資料格式

`raw/<批次>-<案>-original.jsonl.gz` 與 `fixed.jsonl.gz` 均為 gzip 壓縮 UTF-8 JSON Lines，每行一場。AP、CP、EP 對應 A+P、C+P、E+P。每份檔案分開保留 AI 版本。例檔可直接用上面的 Node 指令讀取。[原版正式逐場](raw/formal-A-original.jsonl.gz) · [E+P 正式逐場](raw/formal-EP-original.jsonl.gz) · [C+P 複核修正組](raw/confirm-CP-fixed.jsonl.gz)

- `seed,a,b,v,fix` 是種子、兩邊 bot、方案與過熱修正開關。`rounds,scores,winner,reason` 是終局。`hash` 是依序對雙方動作、引擎事件、完整結算後場面計算的 SHA-256。P 地圖含公開候選欄位，跨 P／非 P 的雜湊本來就會反映該欄位。
- `cycles` 是按出現排序的旗週期，`start,y,end,result` 是出現回合、旗位 y、結束回合與結局。結局 A1/B1 表示得分者，reroll 表示重抽，open 表示終場截尾。`legs` 空陣列表示生成後從未被撿起。
- 每個 `leg` 自拾取至失去、得分或終場。`id,r,end,result` 是角色、拾取回合、結束回合與結局。hit、knockedDown、dropped、score、open 各代表被打掉、倒地、主動放旗、送回、截尾。`before,p,def` 是拾取者原位置、拾取格與守方原位置。`hp,dhp,heat,immune,score` 為動作前血量、守方血量、守方過熱、撿旗者無敵剩餘及撿旗方當時領先分差。`home,defHome,defDist,threat` 是最近得分排的路程、守方離自身得分排路程、守方到旗格路程及能否合法預射該格。`safe,exits` 是該週期生成點的 P 資格和出口數。
- `quiet` 列出全部無分且無擊倒連續段長。`actions` 是動作與方向次數，`timing` 按角色存毫秒總數、次數與最大值。shots、hits、damage、ko、mutual、blocked、sameTarget、carry、stalled、covered 等存原始次數。同格的兩名角色各記一次受阻，除以二即衝突回合數。
- `raw/<批次>-maps.jsonl.gz` 每行一張地圖的種子、適用候選數與所有非牆中線旗點。每一旗點的兩隊資料都含獨立最短步數與求得的路線。路線以 `y × 地圖寬 + x` 編碼，陣列長度減一為步數。[正式地圖原始資料](raw/formal-maps.jsonl.gz)
- [第一輪重播還原的旗週期](raw/archived-traces.jsonl.gz)、[第二輪重播目錄](replays/)、[完整統計](tables.md)、[稽核摘要](raw/audit.json) 可分別檢查個案、全體及可重現性。
