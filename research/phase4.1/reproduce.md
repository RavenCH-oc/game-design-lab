# Phase 4.1 重現與預算

來源是 `c75bdf28b0000e3e0ae06d5eccc3e7238d235921`。種子與候選選法見 [design.json](design.json)。主要組 671001–671008 共 48 場，混合組 672001–672004 共 32 場，保留組 673001–673004 共 8 場。各種子共用短牆圖，初始化確認候選旗點及 RNG 相同。對戰行動與回合時序仍可改變實際旗點。初始優先權由獨立 FNV-1a 字串派生，主要種子 A／B 各四張，混合各兩張，每張交換 AI 座位。

```powershell
npm.cmd ci
npm.cmd run ctf:phase41:prepare
powershell.exe -NoProfile -ExecutionPolicy Bypass -File research/phase4.1/run-low.ps1
node research/phase4.1/tactics.mjs
node research/phase4.1/stats.mjs
npm.cmd run typecheck
npm.cmd run build
node server/tests/phase41-smoke.mjs
npm.cmd test -- --maxWorkers=1
```

在獨立工作目錄重跑完整批次。若已有 `raw/matches.jsonl`，啟動器不會覆寫或補跑。Windows 啟動器只調整自行建立的 Node 程序，設定優先權及親和性後才放行。程式用一個執行緒順序推演，無額外 Worker。任何一組結束才進下一組。各場完成後寫一列。代表回放事前指定為每組各案首種子、Codex 在 A 側。[實際執行紀錄](raw/execution.json) · [候選排序](raw/selection.json)

- [逐場原始資料](raw/matches.jsonl) 保存種子、座位、比分、每面旗分支、優先權使用、即時反制、各項計數及確定性雜湊。沒有額外完整除錯對局。用既有動作重播只核對結算；無重新決策。
- [12 份新研究回放](replays/) 的首列為初始完整狀態，其後每列為雙方動作、事件及結算狀態。另逐回核對 5 份 Phase 4 歷史回放。[逐回核對清單](raw/replay-checks.json)
- [戰術資料](raw/tactics.json) 保存人工例子及歷史種子 651001 第 174 回合短分支。M 的診斷以原動作資料重建該回合之前的 AI 記憶，並比對原 M bot 的決策。MC 案暖身採同一局前六個觀察回合，再指定公開優先權推演。診斷只到一至兩步。
- 盤面重訪包含角色、旗、比分、擊倒與當前優先權，忽略私有 RNG 及回合。最長同格指雙方連續嘗試同一目的格且同時彈回。長冷場沿用 30 回合無分或無擊倒。傷害命中與擊倒以事件計。
- 有效行動沿用 Phase 4 單回合分數向量與淘汰支配類別的代理。為降低資源，本輪固定只取第 8、16、24 回合雙方在場的選擇，不與 Phase 4 的取樣比例直接相比。
