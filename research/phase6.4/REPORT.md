# Phase 6.4 交付驗證

使用者已接受 GS 單旗、四檔難度與 2～10 秒房間設定。10 秒對大師的三場真人試玩均以 2 比 3 落敗，已接受此表現。這是驗收紀錄，沒有據此推估勝率或再調校。

## 如何核對

[正式來源](../../games/ctf/official/) 包含 28 個 TypeScript 檔，LF 共 134,075 bytes，含大師模型。舊 Phase 6.1、6.2 匯入路徑轉送正式實作。試玩房 GS 採用相同核心與 AI。舊歷史引擎保留供研究。模型原始碼與基準的 `games/ctf/phase62/weights.ts` 相同。地圖亂數的 `phase4:pillars:` 前綴是種子格式的一部分。

基準為 `9c01c6507d98a4b9703c5e5f61e6f7115e4408e8`。改動前執行該版 `npm.cmd run ctf:release`，把 `dist/ctf-v1.0/index.mjs` 的原始位元組獨立壓縮保存為[測試基準](../../releases/ctf-v1.0/tests/reference-9c01c65.mjs.gz)。解壓後 SHA-256 為 `435527486489e332b136d4304ee5ac4ed6227ffb50ebfa10c08bbf597c57a2c5`。測試先校驗再載入，無需 Git 歷史。此檔不在[交付清單](../../releases/ctf-v1.0/FILES.txt)。

```powershell
# 以下三項只需 Node，在 lab 根目錄執行
node releases/ctf-v1.0/check.mjs
node releases/ctf-v1.0/tests/parity.mjs
node --expose-gc releases/ctf-v1.0/tests/cost.mjs

# lab 試玩、歷史研究與檢查
npm.cmd ci
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
node server/tests/phase51-smoke.mjs
npm.cmd run ctf:research:release
node research/phase6.3/prepare.mjs
node research/phase6.3/verify.mjs
```

- `npm.cmd run ctf:release` 等同第一項。核對清單與原始碼目錄完全相同，複製至空白 ESM 專案，直接匯入。Node 22.18.0 與 24.23.0 各在圖 42 完成 16 種配對，無安裝或預先建置。
- `npm.cmd run ctf:parity` 等同第二項。[逐回合對照](../../releases/ctf-v1.0/tests/parity.mjs)在 Node 24.23.0 使用 0、1、42、4294967295、861703、861707、861747、890001、891072、892003、892017、892111 與 893001～893052。依序交替 A/B 策略種子 (0,0) 與 (67,193)。每圖四檔兩座全組合含自戰，共 **1,024 場、67,804 回合、133,686 次決策，零差異**。A 勝 498、B 勝 525、平手 1。逐一比對初始地圖、完整狀態、雙方視野、合法動作順序、射程、決策、同輸入結算後狀態與事件陣列、比分和結果。這是相容性抽驗，無法窮舉所有輸入。
- [回放與特殊局面](../../releases/ctf-v1.0/tests/replays.mjs)涵蓋 Phase 5.1 及 6.0～6.3 共 28 份 GS 紀錄、2,506 回合，另驗三個固定局面、錯誤動作、篡改事件、擊倒、重生、無敵。大師在 [890001](../phase6.3/replays/890001-direct-master.json) 依公開視野重跑，R18 主動放旗，R21 安全取旗。
- Windows Node 24.19.0 通過 23 個測試檔、349 項測試、型別檢查、網頁建置、發布驗證與 WebSocket 真人配對、四檔 AI、移射、局面、重賽及 v6 回放。研究相容入口通過 284 回合舊檢查，6.3 另驗 22 份回放、6,520 次決策。不同驗證集有重疊。

## 運行成本與限制

Windows Node 24.23.0 單程序序列量測。先以圖 42 跑 16 場暖機，再以 8 圖各 16 場計時，含每局首次決策建表，不含取得視野、結算、網路和 UI。單位為毫秒。

| AI | 次數 | P50 | P95 | P99 | 觀察最大 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 簡單 | 3838 | 0.008 | 0.014 | 0.999 | 2.610 |
| 普通 | 4631 | 0.021 | 0.084 | 0.978 | 3.093 |
| 困難 | 4797 | 0.055 | 0.939 | 1.203 | 3.331 |
| 大師 | 4576 | 0.082 | 1.000 | 1.465 | 2.575 |

暖機與對戰後強制 GC，`heapUsed + arrayBuffers` 起始 22.64 MiB。三批各保留 32 局大師對普通至第 12 回合，量得 51.31～51.52 MiB，釋放後 26.15～26.29 MiB。與釋放後相比約 0.79 MiB／局。整個量測程序 RSS 約 258～263 MiB，含 V8 保留空間，不會隨每局釋放即時歸還。未見跨局無上限快取。策略記憶與地圖表由每局閉包持有，推演快取限當次決策。

同步決策會佔用事件迴圈。每回合每個在場 AI 只算一次，勿為每次畫面更新重算。以上不含 Discord、WebSocket 與平台其他負載，不能換算為 512 MB 環境可保證的房數。正式原始碼只用 Node 內建 `node:util` 與相對匯入，不新增依賴、寫檔、環境變數、秘密、網路、服務或連接埠。測試程式會使用暫存目錄及讀取歷史檔，請勿部署。

[平台契約](../../contracts/ctf.md) · [交付步驟](../../releases/ctf-v1.0/HANDOFF.md) · [真人試玩程序](../phase6.3/REPORT.md)
