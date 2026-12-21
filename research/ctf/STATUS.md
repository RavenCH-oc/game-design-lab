# 方塊格奪旗研究索引

**GS 是 CTF v1.0 唯一正式玩法，也是目前試玩大廳的規則。** 歷史規則、種子、回放及模擬入口按階段保留。

| 階段 | 問題與已觀察結果 | 報告與資料 |
| --- | --- | --- |
| 原始設計 | 1v1 同步回合。從早期規則演進到 v0.8 的整排得分、種子地圖、旗子週期及過熱。早期 Codex 研究數據使用當時版本。 | [v0.8](../../docs/rules-history/ctf-v0.8.md) · [歷史快照](../../docs/rules-history/) · [Codex AI 研究](../../docs/reports/ctf-codex-report.md) |
| Phase 1 | 比較原版 A、八向射擊 B、短射程 C、八向移動 D。128 個保留種子中，Codex 自我打到 200 回合從 A 的 53 場降為 C 的 10 場；C 仍有長冷場。D 出現反覆碰撞。 | [報告與重現指令](../ctf-v08-directions.md) · [統計與回放](../results/) |
| Phase 2 | P 要求旗點具備合格替代路線。C+P 與 E+P 共用 P，E+P 另有一格斜射。相較 C+P，E+P 的 Codex 自我長冷場較少，持旗未前進較多。保留原版／修正版過熱威脅模型的比較。 | [報告](../phase2/ctf-phase2-report.md) · [統計](../phase2/tables.md) · [種子與重現](../phase2/reproduce.md) |
| Phase 3 | W 的部分拆牆確實改變回家路線，也可能幫到對手。T 有投後還擊，也出現領先方重複投旗回收；保留組 T 自我對戰到 200 回合為 19/128，E+P 為 8/128。TW 有投旗、拆牆、重拾送回的實例。 | [報告](../phase3/ctf-phase3-report.md) · [統計](../phase3/tables.md) · [案例](../phase3/case-index.md) · [重現](../phase3/reproduce.md) |
| Phase 4 | G 減少窄格並增加走位選擇，安全返家尚未優於 W。M／GM 有原地射擊無法命中的新攻擊角度，也有反覆搶旗碰撞；正式 Codex 自我到 200 回合為 EP 5/128、M 69/128、GM 87/128。大廳保留 W 預設。 | [報告](../phase4/ctf-phase4-report.md) · [統計](../phase4/tables.md) · [重現](../phase4/reproduce.md) · [真人試玩](../../docs/ctf-human-playtest-phase4.md) |
| Phase 4.1 | 88 場低資源研究。EP-N 沿用 EP 規則仍長局；MC2 大幅降低同格彈回，保留組仍有兩場 250 回合 0:0；MC3 可解開旗點爭奪，但保留其他格的碰撞風險。 | [報告](../phase4.1/ctf-phase4.1-report.md) · [統計](../phase4.1/tables.md) · [重現](../phase4.1/reproduce.md) · [真人試玩](../../docs/ctf-human-playtest-phase4.1.md) |
| Phase 4.2 | 真人回饋偏好 G 的走位，肯定移射趣味，也指出原操作難在三秒內完成。對腳本時碰撞優先權體感差異不明顯，MC2 保留可選，MC3 保留並暫緩。使用者已實測快速移射，確認操作方便許多，結束待試玩狀態。 | [真人回饋](human-playtest-phase4.2.md) · [新版操作](../../docs/ctf-human-playtest-phase4.2.md) · [雙旗提案](../phase5/design-proposal.md) |
| Phase 5 | G、GM、GF、GMF 各 16 場。雙旗中位局長約 49 回合，雙旗首得分方 32/32 勝，仍有長期無分反例。這是 AI 小樣本結果。 | [報告](../phase5/ctf-phase5-report.md) · [統計](../phase5/tables.md) · [真人試玩](../../docs/ctf-human-playtest-phase5.md) |
| Phase 5.1 | 真人確認雙旗能轉點，也有全程不射擊的分流競速。三輪研究 240 場，只加入 GS 單旗命中奪旗。保留組純跑 0/8 勝，GS 首分 23/32 勝，仍有 131 回合無分。 | [報告](../phase5.1/ctf-phase5.1-report.md) · [決策與真人回饋](../phase5.1/plan.md) · [操作](../../docs/ctf-human-playtest-phase5.1.md) |
| Phase 6.0 | 試玩房收斂為 GS。固定 RC.1 核心，七種策略在 16 個種子配對共 784 場。Codex 對 Attacker 22 勝 10 負，專項 Counter 對 Codex 19 勝 13 負。 | [報告與後續 AI 建議](../phase6.0/REPORT.md) · [交叉對戰](../phase6.0/tables.md) |
| Phase 6.1 | 三檔 GS 正式 AI。在 48 個未調校種子上，普通對簡單 75/96 勝，困難對普通 66/96 勝。 | [評測與回放](../phase6.1/REPORT.md) · [交叉對戰](../phase6.1/tables.md) |
| Phase 6.2 | GS 大師。256 張新圖共 4,608 場，大師對困難 499/512 勝、普通 500/512 勝，決策 P99 為 1.515 ms。對強候選 expert 為 118/256 勝。 | [選拔、弱點與回放](../phase6.2/REPORT.md) · [完整統計](../phase6.2/tables.md) · [實驗紀錄](../phase6.2/PLAN.md) |
| Phase 6.3 | 真人回饋校準。普通對安全繞路的全場無傷局從 120/256 降至 79/256。大師在 942 個安全遠距機會立即取旗。試玩房每回合預設 4 秒，可選 2～10 秒。 | [校準、對照回放與真人驗收](../phase6.3/REPORT.md) · [房間契約](../../releases/ctf-v1.0/HANDOFF.md) |
| Phase 6.4 | 真人已驗收 GS、四檔 AI 與回合計時。正式 TypeScript 獨立交付，1,024 場新舊對照零差異。待整合審查。 | [驗證紀錄](../phase6.4/REPORT.md) · [交接](../../releases/ctf-v1.0/HANDOFF.md) |

正式維護以 [GS 原始碼](../../games/ctf/official/) 與[正式規則](../../docs/ctf-rules.md)為準。歷史實驗指令與結論限各版本。
