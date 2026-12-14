# game-design-lab

獨立遊戲研發庫。目前收錄 **方塊格奪旗（CTF）** 的決定性引擎、AI、四輪研究資料及可連線的真人試玩版。Codex 在這裡設計、實作與驗證玩法；Claude Code 在 [game-room](https://github.com/RavenCH-oc/game-room) 負責正式平台、Discord、網路整合、美術與動畫。

## 開始試玩

安裝 Git、Node.js 與 npm。本次驗證環境為 Windows、Node **24.19.0**、npm **11.17.0**。從新庫根目錄執行：

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd start
```

開啟 [本機大廳](http://localhost:3001/)。選 AI 即可單人試玩；同網路雙人可用終端顯示的網址與房號。大廳預設 W，可選 A、C+P、E+P、T、W、TW、G、M、GM 或固定局面。以 641001 在同一張短牆圖比較 E+P、W、M，並以同種子的另一張柱子圖比較 G、GM。按 Ctrl+C 結束。開發時可用 `npm.cmd run dev`。[第四輪操作與回放](docs/ctf-human-playtest-phase4.md)

Phase 4.1 大廳另有 MC1、MC2、MC3。用種子 671001 比較 M 的碰撞、MC1 的碰撞後短射，以及 MC2／MC3 的碰撞優先權。[Phase 4.1 試玩與回放](docs/ctf-human-playtest-phase4.1.md)

Phase 4.2 在 M、GM、MC1–MC3 支援兩步移射。Shift＋WASD 或右鍵選落腳格，再按方向鍵或左鍵選射向並送出。X 與畫面按鈕仍可開啟，Esc 取消預覽。[快捷操作](docs/ctf-human-playtest-phase4.2.md) · [雙旗初稿](research/phase5/design-proposal.md)

Phase 5 新增 GF 柱子雙旗、GMF 柱子雙旗移射及六個固定局面。試 750501 比較轉點，750505 觀察長期交戰。W 繼續預設。[雙旗操作](docs/ctf-human-playtest-phase5.md) · [64 場研究](research/phase5/ctf-phase5-report.md)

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

真人試玩的下載檔格式為 JSON。把檔名傳給 `npm.cmd run playtest:replay -- <檔名> [回合]`。從新安裝執行 `npm.cmd run build` 後，`node server/tests/playtest-smoke.mjs` 可驗證網頁、WebSocket 與回放，需讓出 3001 埠。正式批次會覆寫同名研究資料，重跑時請使用獨立工作目錄。

## 目錄與版本

| 位置 | 用途 |
| --- | --- |
| [games/ctf](games/ctf/) | core 規則與地圖、bots、scripts 對戰工具、tests、playtest 九案共用的試玩入口 |
| [研究索引](research/ctf/STATUS.md) | 歷史版本、四輪報告、數據、回放、已知限制與候選方向 |
| [server](server/) · [web](web/) | 研究試玩用的房間、同步、重連、局面、匯出，以及棋盤與操作介面 |
| [規則](docs/ctf-rules.md) · [AI 說明](docs/ctf-bots.md) | 原版 v0.8 與 bot 合約。實驗差異由各輪報告及預設定義 |
| [整合契約](contracts/ctf.md) | 如何從指定 Git 版本取得核心、送出動作、讀取事件並重播 |
| [遷移報告](docs/migration-report.md) | 來源、檔案清單、驗證與發布資訊 |

研發基準標記為 `ctf-phase3-baseline`。新遊戲可在 `games/<遊戲名>/` 建立自己的規則、引擎、AI 與測試。

Phase 5.1 新增 [GS 單旗命中奪旗](docs/ctf-human-playtest-phase5.1.md)。先試 851109，再看 851110 的僵持反例。[三輪研究](research/phase5.1/ctf-phase5.1-report.md)
