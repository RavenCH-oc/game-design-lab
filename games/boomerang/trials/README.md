# 迴旋鏢亂鬥研究索引

[試玩入口與操作](../README.md) · [遊戲規則](../../../docs/boomerang-rules.md) · [整合契約](../../../contracts/boomerang.md) · [素材與授權](../assets/CREDITS.md)

**先看判定，再看呈現。** 核心 `createState(seed)` 保留 `island-3`。明示地圖或四人局使用 `arena-1`，新版試玩頁預選晴帆港。核心依 60 Hz 的動作序列推進。連線協定 v4 傳公開快照，三維鏡頭、動畫和畫面校正都在顯示端。各頁的局數有重用種子、換邊及重播，不能相加作為獨立樣本。

## 從問題找證據

| 核對問題 | 實作與可重現資料 | 讀取時留意 |
| --- | --- | --- |
| 四人命中後還要空手多久，浮空島和三坑能否順利通行 | [命中返程與跨島](return/README.md) | 雙橋同圖換規則，再固定規則換圖。四人 B 仍用 A 0.49 m，單機專用。分開看第三人風險、回程反制與交通衝刺 |
| 靜態地形能否改變路線、出鏢和衝刺時機 | [戰術新圖](terrain/README.md) | 單機 `terrain-1`，三張雙人及四人場地、一張四人實驗圖。自然試局、合成技巧與真人試玩分開 |
| 大師持鏢時能否主動出手，踢擊能否創造回程命中 | [原速大師與回程踢擊](master/README.md) | S2＋大師可選 M0 或 M1。分開看一般開局和 4 m 特例，保留格擋的 G 只供離線測試 |
| 提早折返和擋後不能斬，會改變哪些局面 | [遠近戰五檔](series/README.md) | 新版單人預選 S0、P2、B 和原策略。分開看鏢速、實按折返、格擋與組合，AI 不主動折返 |
| 瞄身體和腳下空地有何差別 | [投擲高度比較](height/README.md) | 固定 B 0.58 m 與原策略，分開驗證相同動作、相同畫面瞄點 |
| 鏢心碰到哪裡才命中 | [同線試投與三檔界線](edge/README.md) | 新版單人對戰預選 B 候選。合成靜止靶比較去回程、首次接觸和微調方向 |
| 前版腳圈為何會擦過，對方會不會避過所有鏢 | [雙人對照](duel/README.md) · [研究計畫](duel/PLAN.md) · [固定腳本](../tests/duel-study.ts) | 同一開局分離半徑和策略。另附主動格擋反例。實驗回放用 `flight-1`，不進連線房 |
| 舊局能否照原樣重播 | [步進與回放](../core/engine.ts) · [三個歷史版本](maps/parity.json) · [比較程式](../tests/maps-parity.ts) | 448 局逐刻對舊核心。另有 192 局把原圖 ID 明寫出來做對照。重跑需含基底提交的歷史 |
| 這四張場地怎麼選出來 | [地圖資料](../core/maps.ts) · [配置篩選與換邊](maps/README.md) · [位移與落鏢](maps/physics.json) | 先看無坑雙柱的晴帆港與雙小坑的赤陶窯。空場預覽相符，遭人推擠仍可能改變落地 |
| 四人同時交手有沒有席位偏差 | [群體碰撞](../core/royale.ts) · [近身重排](maps/royale.json) · [160 局各 24 種重標](maps/traces.json) | 把同一批動作交回核心，檢查結果是否依陣列排序改變。不同出生點的戰略優劣另看地圖試局 |
| AI 看了什麼，強弱是否分層 | [入口](../bot.ts) · [最終保留組](ai/README.md) · [歷次版本、資料與反例](ai/HISTORY.md) | 分開看 1,200 局單挑、240 局混合四檔及 1,680 局開場壓力。新手能否看懂反制仍需真人判斷 |
| 三個角色是否真的能上場 | [生成與換模](cast/README.md) · [動作對照](cast/motion.png) · [場景前後比較](scenery/README.md) | 圖鑑與戰鬥共用模型。GLB 另作交換與重載，實戰使用程序模型 |
| 提示會不會帶錯方向 | [投影](../ui/projection.ts) · [送招反例](arena/aim3d.json) · [標籤逐刻記錄](arena/labels.md) | 靠近腳底時，預測位置和實際位置分處游標兩側可使方向相反。以白短線檢查送招 |
| 畫面格擋為何仍會中鏢 | [雙人基準](network/README.md) · [固定延遲掃描](arena/README.md#延遲與反制) · [兩個 3D 視窗實測](arena/browser-delay.md) | D+ 本人畫面可能先於主機判定。要分開看送出、畫面、收到動作和格擋事件 |
| 斷線與再戰能否還原 | [協定](../protocol.ts) · [房間](../room.ts) · [真 WS 測試](arena/README.md#真實-websocket-與席位生命週期) · [轉接測試](../tests/adapter.test.ts) | 每場核對 mapId、cast、match 和事件游標。只保留原席。正常再戰要換種子 |
| CPU、記憶體和繪圖成本如何 | [分離主機與壓測端](arena/README.md#壓力與回收) · [十房長窗](arena/sustained.json) · [繪圖與回收](arena/idle.md) | 主機 RSS、分頁 JS、WebGL 呼叫分開量測。無頭瀏覽器無法代替手機發熱或平台共存測試 |

## 先重算，再試玩

在完整專案根目錄安裝鎖定依賴後，下面幾項不會覆寫已保存的研究資料。第一行為遊戲測試。第二行重算真 WS 的 64 場記錄，無須開瀏覽器。第三行逐刻重播四席全滅。最後一行會啟動隔離的 Chrome 或 Edge、臨時本機主機與嵌入測試端，需 WebGL 2。

```powershell
node_modules/.bin/vitest.cmd run games/boomerang
node games/boomerang/tests/browser.mjs --verify-delay
node games/boomerang/replay.mjs --events games/boomerang/trials/maps/replays/wipe.json
node games/boomerang/tests/browser.mjs --smoke --battle --online --mixed --modes --choices
```

各子目錄保留試驗條件和完整指令。[瀏覽器、壓測及建置](arena/README.md#重現方式)列出哪些程式會寫回檔案。需要再做比較時，請用獨立副本。先依[手動清單](../README.md#activity-手動驗收清單)試真機和真人，再決定混戰、場地、難度與連線候選。
