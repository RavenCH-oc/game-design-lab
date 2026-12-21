# game-design-lab

獨立遊戲研發庫。目前收錄 **方塊格奪旗（CTF）** 的決定性引擎、AI、歷史研究及可連線的真人試玩版。Codex 在這裡設計、實作與驗證玩法。Claude Code 負責正式平台、Discord、網路整合、美術與動畫。[game-room](https://github.com/RavenCH-oc/game-room)

## 方塊格奪旗 v1.0 交付

唯一正式玩法為 GS。玩法與四檔 AI 已驗收，封版分支待整合審查。Node 24.23（最低 22.18）直接執行 [正式 TypeScript 入口](games/ctf/official/index.ts)。整合只複製 [FILES.txt](releases/ctf-v1.0/FILES.txt) 列出的 28 檔，保留路徑。`npm.cmd run ctf:release` 驗證獨立載入與歷史回放，`npm.cmd run ctf:parity` 執行 1,024 場新舊逐回合對照。兩者不需要預先建置。

[接手步驟](releases/ctf-v1.0/HANDOFF.md) · [規則](docs/ctf-rules.md) · [契約與可執行範例](contracts/ctf.md) · [相容性與部署成本](research/phase6.4/REPORT.md)

## 開始 lab 試玩

安裝 Git、Node.js 與 npm。本次驗證環境為 Windows、Node **24.19.0**、npm **11.17.0**。從新庫根目錄執行：

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd start
```

試玩房一律使用 **GS 單旗命中奪旗**。大廳提供簡單、普通（預設）、困難、大師，也能用房號邀請同網路的朋友。開房可選每回合 2～10 秒，預設 4 秒，倒地減半、重賽沿用。種子留空會抽圖，填入 851109 可指定地圖並用相同地圖重賽。大廳另有三個 GS 固定局面，適合檢查預射奪旗、同回合失旗與計分優先。按 Ctrl+C 結束，開發時用 `npm.cmd run dev`。[本機大廳](http://localhost:3001/) · [操作與真人驗收](docs/ctf-human-playtest-phase5.1.md) · [正式玩家規則](releases/ctf-v1.0/RULES.md)

歷史研究需舊版 dist 模組時使用 `npm.cmd run ctf:research:release`。[Phase 6.3 難度校準、計時及真人驗收](research/phase6.3/REPORT.md) · [Phase 6.2 大師研究、保留圖驗證與回放](research/phase6.2/REPORT.md)

## 測試與模擬

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run ctf:map -- 42
npm.cmd run ctf:match -- codex attacker 42
npm.cmd run ctf:tournament -- codex attacker 4 42
```

以上三個 CTF 指令使用原版 v0.8。Tournament 的兩個數字為種子數、起始種子，每個種子交換隊伍。第三輪研究可直接重播倉庫附的 TW 對局；需要重新產生逐回合紀錄時，執行最後一行。

```powershell
npm.cmd run playtest:prepare
node research/phase3/replay.mjs research/phase3/replays/TW-571012-attacker-codex.jsonl 14
node research/phase3/game.mjs TW 571012 attacker codex
```

真人試玩的下載檔格式為 JSON。以 `npm.cmd run playtest:replay -- <檔名> [回合]` 核對回放，支援歷史 v1–v5 與 GS v6。建置後執行 `node server/tests/phase51-smoke.mjs` 驗證 GS 網頁、WebSocket 與回放。歷史 WebSocket 測試會自行帶上 `--research-rules`，研究批次仍可直接呼叫各自的引擎。[研究索引](research/ctf/STATUS.md)

歷史三檔 AI 的 48 張新圖驗證、重現方式與真人驗收見 [Phase 6.1](research/phase6.1/REPORT.md)。Phase 6.0 基準收錄七種歷史策略、16 個正式種子、784 場對戰。重現指令、逐場資料及四檔 AI 建議見[評測報告](research/phase6.0/REPORT.md)。

## 目錄與版本

| 位置 | 用途 |
| --- | --- |
| [games/ctf](games/ctf/) | 核心、AI、對戰工具、測試及歷史引擎 |
| [研究索引](research/ctf/STATUS.md) | 歷史版本、各階段報告、數據與回放 |
| [server](server/) · [web](web/) | 研究試玩用的房間、同步、重連、局面、匯出，以及棋盤與操作介面 |
| [規則](docs/ctf-rules.md) · [AI 說明](docs/ctf-bots.md) | 正式 GS 規則與歷史 bot 說明。舊版見 [規則歷史](docs/rules-history/) |
| [整合契約](contracts/ctf.md) | 如何從指定 Git 版本取得核心、送出動作、讀取事件並重播 |
| [遷移報告](docs/migration-report.md) | 來源、檔案清單、驗證與發布資訊 |

研發基準標記為 `ctf-phase3-baseline`。新遊戲可在 `games/<遊戲名>/` 建立自己的規則、引擎、AI 與測試。
