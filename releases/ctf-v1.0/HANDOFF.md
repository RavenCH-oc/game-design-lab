# 方塊格奪旗 v1.0 交接給 Claude Code

玩法與四檔 AI 已完成人工驗收。此分支供封版審查。等使用者核准、以 merge commit 合併 main 並在合併結果建立 annotated tag `ctf-v1.0.0` 後，再從該 tag 取正式副本。RC.1 留作歷史基準。

1. 先讀[玩家規則](../../docs/ctf-rules.md)、[平台契約與可執行範例](../../contracts/ctf.md)、[驗證紀錄](../../research/phase6.4/REPORT.md)。在 lab 確認 `git rev-parse HEAD` 等於 `git rev-parse "ctf-v1.0.0^{}"`，記錄完整 SHA。
2. 從 [games/ctf/official/](../../games/ctf/official/) 複製 [FILES.txt](FILES.txt) 列出的 28 個檔案，保留相對路徑。下例在 lab 根目錄執行，先輸出到新的暫存目錄供核對。

```powershell
$source = Resolve-Path games/ctf/official
$stage = Join-Path ([System.IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
$target = Join-Path $stage games/ctf/official
foreach ($file in Get-Content releases/ctf-v1.0/FILES.txt) {
    $dest = Join-Path $target $file
    New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
    Copy-Item -LiteralPath (Join-Path $source $file) -Destination $dest
}
$target
```

3. 在 game-room 以相同的 `games/ctf/official/` 路徑放置整份副本，包含大師靜態權重。唯一入口為 `index.ts`。不帶 lab 伺服器、網頁、測試、回放、研究、patch、dist 或舊版 mjs。ESM 專案 Node 24.23（最低 22.18）直接執行。先跑契約範例，預期第 35 回合 B 以 3 比 0 勝。
4. **勿在 game-room 重寫或修補核心與 AI。** game-design-lab 維護地圖、狀態、規則、結算、AI 與原始碼。若發現差異，回報版本、重現步驟及去識別的受控輸入，由 lab 修正並交付新版本。
5. game-room 負責薄轉接、Discord、房間與連線、畫面同步、UI、手機與鍵鼠操作、動畫、美術及音效。只登記 `ctf` 的 GS 單旗及簡單、普通（預設）、困難、大師。別帶入 lab 固定局面、研究策略或指定種子選項。

## 接線驗收

- `gameInfo.roundSeconds` 定義 **2～10 整秒、預設 4 秒**。房間伺服器負責截止時間，開局倒數 3 秒，倒地半時，全體在場真人完成可提早結算。`getConfig().roundSeconds` 的 3 只供歷史相容。
- 以公開快照重畫。不可傳送 `seed`、`rngState`、未預告旗點、對手待送操作或完整回放。測試預射奪旗、無敵擋槍與得分先於射擊。
- Discord 斷線保留 30 秒，缺動作視為等待。重連保留原 AI。正式重賽換新種子、重建 AI、沿用房間時間。離開或逾期由平台判負，清除舊計時與引用。
- 在手機直橫向實測倒數、預覽、移射與重連。共用主機確認多房同時結算成本，詳見[量測與限制](../../research/phase6.4/REPORT.md)。
