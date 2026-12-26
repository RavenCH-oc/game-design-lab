# 素材說明

本原型原創的向量圖示以 SVG 路徑繪製。`mark.svg` 是雙鏢圖記，`throw.svg`、`recall.svg`、`melee.svg`、`kick.svg`、`dash.svg` 分別表示投擲、召回、揮砍、踢擊及衝刺。

## 原創美術

- [角色生成器](../cast/actors.mjs)以程式建立皮普、鉚釘、焰尾的關節、表情、飛行配件、圓甲、圍巾、披風、尾巴和迴旋鏢。透明頭像（192 px WebP 選角與實戰、384 px PNG 圖鑑備援）、[四份 GLB](../cast/glb) 與[展示頁](../gallery.html)都來自這些模型。轉台、背景 `horizon.svg` 和 12 組動作為本遊戲製作。替換所需的尺寸、樞紐、握點、座標與動作採樣見[模型說明](../trials/cast/README.md)。
- [浮島](../scenery/island.mjs)由地圖資料、程序幾何和本機生成貼圖組成。包含天空、旗幟、帆船、燈塔、風車、窯口、水晶與塌陷碎片。色調、取景、貼圖重建與高低畫質差異見[場景說明](../trials/scenery/README.md)。
- 立體戰場使用正交鏡頭，技能提示和標記由 Canvas 2D 繪製。平面模式沿用原創 Canvas 角色與武器。按鍵、識別環與冷卻盤使用 SVG、CSS、Canvas 和幾何模型。文字採裝置系統字型，未附字型檔。沒有其他圖庫素材、外部 CDN、音樂或音效。
- [4:3 封面](../trials/cast/cover.md)以同一組角色與晴帆港模型重新擺姿與取景。格擋光弧、拋鏢手勢、天空與旗幟由[出圖程式](../tests/cast-cover-art.mjs)繪製。另有縮圖及系統字型的標題試排。
- 研究區的開發前後圖、角色圖、戰場與多端截圖均來自上述程式在本機繪製的合成對局或展示頁。

## 第三方程式

本次唯一新增的直接相依套件為 [Three.js](https://github.com/mrdoob/three.js) 的官方 npm 套件 [three 0.188.0](https://registry.npmjs.org/three/-/three-0.188.0.tgz)，包含同版附屬工具 GLTFExporter 與 GLTFLoader。鎖檔固定版本與套件完整性，沒有另裝型別套件或原生擴充。適用 MIT 授權，[原文](THREE-LICENSE.txt)與上游同版 LICENSE 相同，遊戲建置亦附 `assets/THREE-LICENSE.txt`。原創角色素材並未取自 Three.js 範例。

```
sha512-GaivmqgAanchd5Jcw3qV2BY6HwWjkJsYDIuG7MHFNAiVFqrJJjgUtZR+wfCNNIfoWb7pFGcI5nywzfeyvCamYg==
```

## 從原始檔重建

在庫根使用 Node.js 22.18 以上。場景每次開啟按地圖生成，不需另外安裝建模軟體。只要執行遊戲可略過模型匯出及出圖。下列匯出與 `--write` 會覆寫衍生檔，出圖與展示頁測試需要 Chrome 或 Edge 和 WebGL 2。

```powershell
npm.cmd ci
node games/boomerang/cast/export.mjs
node games/boomerang/tests/cast-capture.mjs --write
node games/boomerang/tests/cast-cover.mjs --write
node_modules/.bin/vitest.cmd run games/boomerang/tests/cast.test.ts games/boomerang/tests/scenery.test.ts
node games/boomerang/tests/cast-gallery.mjs
node games/boomerang/play.mjs --build
```
