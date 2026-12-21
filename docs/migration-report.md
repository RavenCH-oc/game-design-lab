# CTF 研發庫遷移報告

2026-12-04，Windows 11／PowerShell、Node 24.19.0、npm 11.17.0、Git 2.55.0。遷移對象是本機最新試玩分支，涵蓋三輪研究。沒有進行 Phase 4。

## 來源與範圍

- 來源為 [game-room](https://github.com/RavenCH-oc/game-room)，本機 `D:\codex\game-room-ctf-lab`，分支 `feat/ctf-human-playtest-phase3`，完整 HEAD `a15c158cd0aa607183772948b1d8fece3f943f56`。
- 目標為 [game-design-lab](https://github.com/RavenCH-oc/game-design-lab)，本機 `D:\codex\game-design-lab`，主分支 `main`，發布標記 `ctf-phase3-baseline`。建立前目標目錄不存在，經授權的 git ls-remote 成功回傳空集合。新庫獨立 git init。
- 來源共 6 個本機分支，依序為 v0.8 main、Phase 1、Phase 2、第二輪試玩、Phase 3、第三輪試玩，皆為 HEAD 祖先。只有一個工作樹，stash 為空；沒有未提交或一般未追蹤檔。已檢查分支樹、提交歷史、忽略檔與早期規則版本。[完整 SHA、提交主旨、歷史規則對照](migration/source-history.json)
- 盤點採逐檔處理。237 個來源追蹤檔中，233 個按原路徑遷入，包括 133 個 research 檔、51 個 games/ctf 檔、17 個早期 AI 報告及原測試 CI。來源 README、AGENTS、CLAUDE 由本庫指引取代；正式平台規劃 docs/web-v1.md 留在上游。該規劃的歷史條文可從[來源版本](https://github.com/RavenCH-oc/game-room/blob/0381b6231f9cdbe266837a1452f3547150fdaa5e/docs/web-v1.md)查閱。[來源路徑、原始位元組數、SHA-256 與處置](migration/source-files.json)

## 資料與可重建性

| 檔案群 | 實際保存與重現方式 |
| --- | --- |
| 第 1／2／3 輪資料 | research 共 9,881,919 bytes（來源）。原樣保存 JSONL、37 個 gzip、參數、種子、統計、負面結果及代表性回放。來源單檔最大為 B-validation.jsonl，343,095 bytes。依[研究索引](../research/ctf/STATUS.md)進入各輪重現指令。 |
| 私有試玩回放 | Git 忽略的 35 個原件共 2,948,443 bytes，v1 有 16 個、v2 有 19 個。含玩家暱稱，原件留在來源 playtest-replays/；另逐位元備份到新庫忽略的 .local-archive/playtest-replays/&lt;SHA-256&gt;.json。公開清單以摘要識別，原檔名與備份對照在本機 .local-archive/replays.json。35 份均用新庫 replayCli 完整核對。真人輸入以原檔保存。 |
| 生成引擎與網頁 | 來源忽略的 330 個檔案包括試玩引擎 38、Phase 1 副本 54、Phase 2 副本 216、Phase 3 副本 19、網頁產物 3。在獨立目錄由 prepare、三輪研究 prepare 及 build 重建，330/330 與來源逐檔 SHA-256 一致。 |
| npm 依賴 | 依原 lockfile 安裝；調整根套件名稱與說明。node_modules 不隨庫發布。其他遊戲、登入、正式 Discord、平台部署不在交付內。 |

原始研究資料與產物保存在來源原處。遷移額外從 Git 物件匯出 v0.1 至 v0.7 的 9 份規則修訂，v0.8 後移至 docs/rules-history/ctf-v0.8.md。[規則歷史](rules-history/README.md)

## 結構與必要改動

保留 games/ctf、research、server、web 的既有相對路徑。server 中 10 個檔案含房號配對、回合計時、WebSocket、重連、回放與測試；web 中 10 個檔案實作本機及區網試玩的大廳、棋盤和操作。這是雙人試玩與固定局面的依賴。沒有另建通用引擎，也沒有從其他工作目錄搬入平台。

舊研究建置器引用只有上游才有的 commit，部分比對會把後來新增的試玩檔也視為差異。三個研究 prepare 改為驗證本庫的凍結輸入 SHA-256（文字換行標準化為 LF）。核心、AI、配置、補丁與結算均保留原件；來源 commit 代號仍作為歷史 bot 版本。新增研究索引、整合契約、來源清單及行為核對指令。歷史報告的數字保留原口徑，操作文件改為新庫指令。

## 實際驗證

| 檢查 | 結果 |
| --- | --- |
| 乾淨安裝及獨立性 | 新庫與另一個空目錄各自安裝 lockfile（各 39 個套件）。獨立目錄僅複製可提交檔，不含來源 .git、node_modules、dist、私有回放。兩處皆通過根型別檢查、16 個測試檔 294/294 及 Vite 建置。三份研究 tsconfig 也在獨立環境通過。 |
| 逐回合行為 | 來源直接讀取本機既有引擎，新庫讀取從補丁重建的引擎。六案各跑 42 Codex 自我、571002 攻擊型／Codex、571012 Codex／攻擊型。18 場合計 1,445 回合的初始完整狀態（含地圖）及逐回動作、有序事件、新完整狀態 SHA-256 全數相等；涵蓋旗、HP、擊倒、比分、私有 RNG、終局與回合數。未納入外層執行時間、檔名或房號。 |
| 戰術局面 | W 571017/50、571031/12，T 571002/39、571114/122，TW 571012/14。五案均重建私有局面與 AI 歷史，接管第一回合與原回放一致。TW 的 A1 當時倒地，驗證器依原調度略過該角色。 |
| 歷史研究回歸 | Phase 1 檢查 46,536 個射線條件、20,736 個移動條件，核對 2,304 筆已存對局及案例重跑。Phase 2 的 72 個 E 射程條件、P 路線、過熱及重播通過，audit 檢查 4,352 筆批次資料、2,318 項路線與 10 個代表回放。Phase 3 通過 46 個固定結算、3 場 E+P 歷史雜湊及鏡像選牆檢查。 |
| 真人與連線 | 本機 HTTP、WebSocket 試玩整合測試通過。六案各驗證雙人、攻擊型、Codex、runner、random，共 30 組；六場雙人操作測試各走完 250 回合、下載、落檔並以 CLI 重播。此為自動化測試；本次沒有招募真人評估遊戲性。 |
| 對戰工具 | 地圖 42 得 17 面牆、10 個原版候選旗格；v0.8 Codex／攻擊型第 55 回合 3:1。Tournament 42–45 換邊共 8 場，Codex 8 勝。TW 571012 的研究重播核對 73 回合。 |

[18 場及五局面的實測摘要與 SHA-256](migration/behavior.json)。驗證固定種子與歷史資料，沒有全數重跑數千場正式實驗。決策耗時受設備與平行負載影響。npm 首次離線安裝因快取缺 ws 失敗，改用正常 ci 完成；沙箱限制 localhost 連線後，以允許的本機連線重新跑完整整合測試通過。

## 使用及交付

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd start
```

試玩網址為 http://localhost:3001/。停止伺服器後可執行：

```powershell
npm.cmd run typecheck
npm.cmd test
node scripts/ctf-baseline.mjs --check
node server/tests/playtest-smoke.mjs
npm.cmd run ctf:tournament -- codex attacker 4 42
node research/phase3/replay.mjs research/phase3/replays/TW-571012-attacker-codex.jsonl 14
```

[整合契約](../contracts/ctf.md)列出 core、公開視野、預設、事件、AI 及兩種回放格式。平台可從固定 tag 檢出使用；本次沒有發布 npm 套件或修改 game-room。後續從[研究索引](../research/ctf/STATUS.md)閱讀 G/M/GM 提案與待真人確認事項。

## Git 發布

交付 refs 為 `refs/heads/main` 與 `refs/tags/ctf-phase3-baseline`。下列指令可重新核對遠端與本機的完整 SHA。附註標記要取 peeled commit。

```powershell
git rev-parse main
git rev-parse 'ctf-phase3-baseline^{commit}'
git ls-remote origin refs/heads/main refs/tags/ctf-phase3-baseline 'refs/tags/ctf-phase3-baseline^{}'
```

發布前核對來源 237 個追蹤檔及 1,797 個忽略檔的 SHA-256、refs、工作目錄狀態與 remote 均與盤點一致。另從 Git 暫存物件讀回 254 個檔案，含解壓後檢查的 37 個 gzip，沒有暱稱回放、依賴目錄、私鑰或掃描規則命中的憑證。獨立執行 Phase 1 的 A/dev 批次得到 64 組對局設定，Phase 3 案例工具成功生成 11 場原回放及 3 個替代局面。

初始化程式與資料提交為 [0909b92adfc2a765277363b82128294ddf5de8ad](https://github.com/RavenCH-oc/game-design-lab/commit/0909b92adfc2a765277363b82128294ddf5de8ad)。已推送並由 GitHub 讀回相同 SHA。[初始化 CI](https://github.com/RavenCH-oc/game-design-lab/actions/runs/47333832915) 在 Ubuntu 的 Node 22.18.0、24.x 均通過安裝、測試、型別檢查及建置。GitHub 對既有 checkout/setup-node v4 的執行環境提出棄用提示，工作皆成功。

封版提交僅補上發布紀錄。[遠端 main](https://github.com/RavenCH-oc/game-design-lab/commits/main) 與[基準標記](https://github.com/RavenCH-oc/game-design-lab/releases/tag/ctf-phase3-baseline) 同批發布，標記指向封版提交。Git 封存版完整提交為 `$Format:%H$`（工作樹請執行上方 rev-parse）。本機的 `.local-archive/publication.json` 另存發布後從 GitHub 讀回的 main、tag 物件與 peeled commit 完整 SHA。
