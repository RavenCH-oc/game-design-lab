# 同一條投擲線，三種傷害界線

[新版單人對戰](../../README.md)先試 **B 候選 0.58 m 與原策略**。在[局前](edge-ready-depth-360.webp)開[操作與設定](edge-menu-depth-360.webp)，按「同線試投」。按「返回」再開設定就能換檔。只看黃點中心是否到了腳圈外緣，鏢翼和點的大小不計。下表 A、B、C 是檔位，畫面「A 席鏢」指投手。

| A 原版 0.49 m | B 候選 0.58 m | C 對照 0.64 m |
| --- | --- | --- |
| ![A 擦過](edge-A-depth-360.webp) | ![B 首次接觸](edge-B-depth-360.webp) | ![C 更早接觸](edge-C-depth-360.webp) |
| 第 246 刻，差 2.80 cm | 第 245 刻，去程命中 | 第 244 刻，去程命中 |
| [桌機 3D](edge-A-depth-1280.webp) · [2D](edge-A-flat-1280.webp) · [手機 2D](edge-A-flat-360.webp) | [桌機 3D](edge-B-depth-1280.webp) · [2D](edge-B-flat-1280.webp) · [手機 2D](edge-B-flat-360.webp) | [桌機 3D](edge-C-depth-1280.webp) · [2D](edge-C-flat-1280.webp) · [手機 2D](edge-C-flat-360.webp) |
| [A 動作檔](line-A.json) | [B 動作檔](line-B.json) | [C 動作檔](line-C.json) |

## 固定輸入

[合成器](../../ui/edge-example.ts)用極光台、投擲起點、種子 42、C150，雙方正常移動至第 216 刻。投手在 (0, 4)，靶在 (偏距, 0)。直投方向 (0, −1)，靶全程站定。每次按原動作重播，不執行 AI。除界線外三檔同條件，換邊時反射 x 並交換席位。A 用 `arena-1`，B、C 用 `flight-1`。

| 偏距及動作 | A | B | C |
| --- | --- | --- | --- |
| 0.518 m，接回再直投，第三投朝靶偏 2.8° | 第 246、304、348、406 刻去回程皆 0.518 m，第 448 刻去程命中 | 首投 0.580 m 即命中 | 首投 0.640 m 即命中 |
| 0.518 m，第一投就偏 2.8° | 去程命中 | 去程命中 | 去程命中 |
| 0.61 m，直投 | 兩段均差 12 cm | 兩段均差 3 cm | 第 245 刻去程命中 |
| 0.78 m，直投 | 落空接回 | 落空接回 | 落空接回 |
| 0.78 m，投後第 40 至 67 刻投手橫移，改變回程 | 第 303 刻回程命中 | 第 302 刻回程命中 | 第 302 刻回程命中 |

「最近刻」循環各段。[A 首次回程](edge-return-depth-360.webp)與[微調後](edge-tilt-depth-360.webp)可以接續比較。命中時掃掠只到首接觸，後續沒有再投或延長線。比較[實戰](live-B-depth-1280.webp)與關閉量尺的 [A](field-A-depth-360.webp)、[B](field-B-depth-360.webp)。實戰按快照畫鏢心，命中用截點。量測用鏢和受擊者同一分刻的最近點。身體模型保留當刻動作，白點標出量測中心。開量尺時不疊粉色實體輪廓。

## 如何核對

在庫根目錄按鎖檔安裝後執行以下指令。瀏覽器回歸需要 Chrome 或 Edge。

```powershell
node games/boomerang/replay.mjs games/boomerang/trials/edge/line-A.json games/boomerang/trials/edge/line-B.json games/boomerang/trials/edge/line-C.json
node_modules/.bin/vitest.cmd run games/boomerang/tests/edge.test.ts games/boomerang/tests/flight-contact.test.ts games/boomerang/tests/duel-lab.test.ts
node games/boomerang/tests/browser-duel.mjs
node games/boomerang/tests/browser.mjs --online --duel-only --stable --lab-entry
```

- [單元測試](../../tests/edge.test.ts)各組兩次獨立合成，比對完整快照及掃掠，再重播序列化動作兩次，比對終局與事件。[既有邊界](../../tests/flight-contact.test.ts)涵蓋原版精確切線的浮點例外、柱、格擋、接回與停留。
- [瀏覽器](../../tests/browser-duel.mjs)檢查 1280×720、360×740 的立體與平面模式，從實際畫筆還原腳圈外緣和鏢心，核對投影幾何，容許差小於 0.05 CSS px。直式另測 B 的兩種像素密度。此值不含螢幕抗鋸齒和人眼誤差。輸出在 `trials/arena/build`。手機為瀏覽器模擬，實機和真人感受待驗。
- 2.8 cm 在手機實戰可小於一像素，需用放大圖與數字確認。去程經過之後仍可能回程命中，額外的即時擦身提示也會和格擋、接回提示競爭，因此只在回看提供距離。靜止靶僅檢查局部幾何，無法推論其他漏判、網路狀況或真人勝率。
- [前版研究](../duel/README.md)保留 `84bc527` 的原始結論與策略反例。試玩可一鍵還原 A、原策略並取消定點。要比對舊畫面，另用該版本的乾淨副本。
