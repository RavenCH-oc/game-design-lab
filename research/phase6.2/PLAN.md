# GS Master 實驗紀錄

起點為 `cbe4426cdb68277a0d9c44d7a006f8eb660f779c`。只更換決策器。對局由 GS 核心結算，策略收到各自的 getCharacterView，無未決動作、種子、環境亂數或對手身分。公開欄位包含已公告的目標和上次出旗格。無目標時只估計各可能格的平均路程。

## 預先規劃

1. A 重演 Phase 6.1 的 861701–861748。比對 Hard 對局與三份完整樣本。量化踏旗當回合被奪、同一旗多次交替、持旗路線循環。區分確定的結算順序、已知對手出招才看得出的反事實，以及當下真的可辨識的風險。
2. B 在 862001 起的開發地圖比較不同假說。先試改進局面估值與搶不到旗時的下一旗站位。再分別檢驗同步矩陣的保守回應、對手預測和多步續局，檢查新增成本是否划算。用小批次換邊，避免只靠鏡像出生的單邊偏差。
3. C 在額外開發圖交叉比賽，保留強候選、舊研究策略與打法不同的對手。觀察非遞移、進攻效果與自身對局。先看失敗和極端局，再決定下一輪。記錄當時程式與參數，避免把淘汰邏輯帶入正式模組。
4. D 選定並凍結策略後才開新保留組。預計 Hard / Normal 各至少 128 張獨立種子圖，其他各至少 48 張。每圖兩場互換出生，確定性自戰只跑一次。信賴區間以地圖為抽樣單位。若再調校則整組轉作開發，重開未見組。

## 衡量口徑

- 延續 Phase 6.0 / 6.1，勝率分母含平局，得分差從受測方看。命中奪旗後未再失旗直接得分算轉換，下一回合就遭命中奪回算立即反搶。另計同一旗從出現至得分或重抽的交換次數。
- 長無分、長無命中／拾旗／得分、連續完全無移動／射擊／旗事件分別記錄。持旗方未發生有效交戰時重返舊格可觀察繞路，但不等同無效。決策以單次呼叫計時，含首次建表，獨立檢視單執行緒與極端成本。
- 最終保留完整回放的選取原則為對 Hard 最大勝差、最大敗差、最多連續交換及自戰最長無實質進展，各項同值取種子與座次在前者。額外特殊案例另註理由。
- 人類試玩感受與跨策略勝率分開判讀。候選與正式版本都不能辨識對手名稱、推測環境亂數或記憶測試地圖答案。
## A 與第一輪 B

`npm.cmd run ctf:release` 後，在 repo 根目錄執行下列命令。生成檔放 dist，保留組尚未啟用。

```powershell
node research/phase6.2/baseline.mjs
node research/phase6.2/check-model.mjs
node research/phase6.2/league.mjs dist/b1.gz 862001 10 6 prior,reply,guard,two,duel:hard,normal,counter prior:prior reply:reply guard:guard two:two duel:duel
node research/phase6.2/league.mjs dist/b2.gz 862011 32 7 prior,reply,guard,two,duel:hard,normal,counter prior,reply,duel:guard duel:two prior:reply
node research/phase6.2/summary.mjs research/phase6.2/b2.gz
node research/phase6.2/watch.mjs 862003-reply-hard 10 19
```

A 三份完整回放逐項相同，624 場有 Hard 的舊對局比分、擊倒、勝負、回合、停滯指標及雙方主要事件統計一致。672 個 Hard 席次踏旗 1,155 次有 234 次當回合失旗，1,000 次命中奪旗有 966 次直接送回、22 次下一步被奪回。2,769 次地面拾旗中，同一旗發生至少三次命中轉手的旗只有 6 面。38 場長無分、6 場長冷場、10 個 Hard 席次全局持旗重訪至少三次。三個指定案例有代表性的機制，也有罕見程度上的差異。

- 861703 R21 對方在旗右兩格，Hard 仍踏入。R22 朝右追射落空。對手在旗旁一格才加重預射機率，漏掉直射第二格，屬預測與失旗後估值。留步可避開這一槍，但對手可以改招。
- 861707 R42 踏旗遭移射、R43 斜射取回，R47 又失、R48 反奪兼擊倒。原有候選已有這些招式。單步未充分評估後續交換與冷卻，移射射向及回家側移也有同步猜招的不確定性。
- 861747 R32–95 雙方在交戰距離，連續 61 回無有效進展。只記相鄰重複局面偵測不到持旗者在兩格間折返，且只估下一步的安全性。涉及跨回合規劃，不能藉單次加重朝家走就保證不被反搶。

B 共同以路徑上的追兵接近餘裕、旗點可達時間、冷卻與下一旗平均站位估值。prior 用跑旗／守旗先驗，reply 再用對手面對先驗的回應分布，guard 用線性加權正遺憾匹配近似同步混合解，two 推演兩回合，duel 另納入矩陣對手。以 6,850 個聯合候選和獨立核心對照公開結果。

B1 探索 350 場。除 guard 外四者各自 10 場自戰全平，常在旗兩側同時開槍、過熱前等待。B2 加測 1,280 場，對 Hard 的勝場依上述順序為 56、60、42、61、64（各 64 場）。duel 對 two 卻 23 勝 5 平 36 敗。reply 對 Hard 有 26 場長冷場。現階段保留 duel 和 two 作敵手，未選冠軍。下一步調整持旗前進誘因、混合取樣與循環記憶，另測對手模型、估值與選擇性推演。
## 第二輪 B，定路線、混合、歷史資訊

三批各 810 場，均為 862043 起 18 圖與 7 個工作執行緒。下列為 league.mjs 最後一段參數；每個名稱另加一次該名稱與自己的配對。首批使用 cc36473 的舊候選為對手，程式移至 pilot.ts，算法不變。

- b3 `lane,mix,bold,safe,short:hard,normal,two,duel`。lane 限制下一旗站位權重、增加聯合位置與持旗重訪成本。mix 按期望值做溫度 2.4 的 softmax 抽樣，bold 不納入矩陣，safe 降溫至 1，short 只展一層。lane 對 Hard 35/36 且持旗重訪 0，但自戰仍 18 場全平。mix 自戰 0 平，對 Normal 24/36；safe 分別 0 平、34/36。混合應集中在真正有猜測的接戰處。
- b4 `steady,adapt,hedge,read,light:hard,normal,two,duel`。steady 只在附近抽樣。adapt 按三種旗權身份從連續兩個公開狀態調整跑旗、最佳回應、預射與等待分布的權重。read 降低矩陣比重。hedge 在模型預期與最壞回應的加權收益上求混合解，light 只展一層。對 two / duel，steady 10 / 11 勝，adapt 3 / 6 勝，read 8 / 5 勝，hedge 22 / 12 勝。read 對 Hard 與 Normal 都 36/36。短局的歷史更新容易把偶發等待看作長期習慣，不能只看單一對手。
- b5 `rush,line,orbit,cut,cool:hard,normal,two,duel`。以 steady 為底，rush 優先最短保證送回路線，line 有餘裕時按送回後兩步的平均路程選得分格，orbit / cool 另對有預射直線的拾旗扣 22 / 45，cut 在 orbit 使用加權矩陣。對 Hard / Normal，rush 平均分差 +1.69 / +1.89，line +2 / +2，orbit +2.28 / +2.14。orbit 兩組 118 次踏旗都未當回合失旗，對 duel 卻只有 10/36，32 次奪旗只送回 9 次。cut 對 two 23/36、duel 13/36。保留路線改良。下一步對混合打法學習預測和續局價值，測試是否能兼顧既有策略與強候選。

研究用局面庫的產生方式如下，僅取已結算的動作作標記。正式決策不讀局面庫。此批獨立於篩選與最後保留組。

```powershell
$env:CTF_SAMPLES='1'
node research/phase6.2/league.mjs dist/lessons.gz 862201 48 7 undefined
Remove-Item Env:CTF_SAMPLES
```
## C1–C3，離線預測與局面價值

第二輪 B 及局面庫均可在 7d5e81b 重建。b3–b5 的 screen-b.json.gz 及以下 screen-c.json.gz 以批次為索引，rows 為逐場統計，timing 為各配對首方決策微秒的 P50/P95/P99/最大。由 pack.mjs 壓縮，省略中間批次每次決策的計時。保留組不採用此簡化。

```powershell
node research/phase6.2/examples.mjs dist/lessons.gz dist/shots.f32
node research/phase6.2/examples.mjs dist/lessons.gz dist/positions.f32 value
node research/phase6.2/fit.mjs dist/shots.f32 dist/fit4.json 862241 4 10
node research/phase6.2/fit.mjs dist/shots.f32 dist/fit12.json 862241 12 10
node research/phase6.2/fit.mjs dist/positions.f32 dist/value12.json 862241 12 12
node research/phase6.2/league.mjs dist/c1.gz 862061 16 7 learn,crux,mini,small,keen,sharp:hard,normal,duel,two,cut learn:learn crux:crux mini:mini small:small keen:keen sharp:sharp
node research/phase6.2/league.mjs dist/c2.gz 862061 16 7 point,worth,blend,profit,secure:hard,normal,duel,two,cut point:point worth:worth blend:blend profit:profit secure:secure
node research/phase6.2/league.mjs dist/c3.gz 862077 32 7 profit,secure,sharp:hard,normal,duel,two,cut profit:secure,sharp secure:sharp profit:profit secure:secure
```

- 4,752 場 397,249 回，前 40 張訓練、最後 8 張開發驗證，依交叉熵選輪。動作模型為每個候選的 42 項相對幾何及戰況特徵、單層 4 或 12 單元打分，對同一局面的合法候選做 softmax。387,588 訓練、77,566 驗證，均勻猜測期望 16.68%，4 / 12 單元各 59.25% / 62.55%。不含策略名稱與絕對座標，記錄已結算的選擇作離線標記。另一個模型用雙方 36 項局面特徵的共享打分差估下一分。只用可見且最後有送回的旗，263,785 訓練、53,601 驗證，12 單元第 11 輪達 85.29%。近距離比這個全局數字難。兩者只輸出固定的小陣列，fit.mjs 確定性初始化、排序與訓練，無第三方依賴。
- C1 1,056 場，learn 的預測搭配兩層與矩陣對手，mini 一層對 Normal 只贏 18/32，learn 32/32。small 的 4 單元對 duel 較好、對 cut 較差。keen 只信預測，16 場自戰 8 場長冷場。crux 在模型與最壞情境間分配權重求混合解，sharp 用 learn 外加預射風險項。
- C2 880 場，同圖加上得分估值。worth 以 84% 學習估值混合手工估值，blend 用 42%，point 一層，profit 附加預射風險，secure 求加權矩陣混合解。profit 對 duel 從 sharp 的 18/32 到 28/32，但自戰 15/16 場至少 10 回完全空轉，雙方常在旗外兩格一同等待。
- C3 另 1,216 場。profit / secure / sharp 對 Hard 贏 63 / 63 / 64，對 Normal 贏 64 / 61 / 64，對 duel 贏 49 / 48 / 36，對 two 贏 44 / 46 / 32，對 cut 贏 49 / 50 / 35，各 64 場。secure 對 profit 42/64，自戰 3/32 長冷場，profit 17/32。暫以 secure 為最強參照，繼續檢驗選擇性深搜、循環修正、運算效率與不同的對手。
## C4–C5，搜尋預算

C4 1,056 場，C5 在新 48 圖 3,072 場，精簡逐場資料在 screen-c45.json.gz。共同用數字快取相同局面的結果，並在公開位置未變時提高對手會留步的機率。fiber 完整兩回合，sieve 只對機率最高四個回應再推演，dash 兩個，shield 在 sieve 加預射避險，press 對長持旗加追近誘因，tree 在轉手且距離兩格內再看兩種回應。

- C4 dash 對 secure 有 22/32。C5 擴樣後 dash / press / sieve / tree 對 secure 只有 40 / 34 / 39 / 37 勝（各 96），對 Hard 96 / 94 / 94 / 95 勝，對 Normal 95 / 96 / 94 / 96 勝。tree 與 press 直接比為 47 勝 1 平 48 敗，並行 P95 約 5 ms 對 2 ms，沒有必要一律多展開。dash 自戰 6/48 場長冷場，完全停滯十回以上 0 場。
- 862109 press 對 two 的 R62 起，雙方移射搶同格，反覆撞停。雙方位置沒變仍可能正在移動，單純提高留步機率會持續做錯決定。下一輪從上一個己方落點與公開結果區分這個情況，並再取強對局重訓。

```powershell
node research/phase6.2/league.mjs dist/c4.gz 862109 16 7 fiber,sieve,shield,tree,press,dash:hard,normal,duel,two,secure fiber:fiber sieve:sieve shield:shield tree:tree press:press dash:dash
node research/phase6.2/league.mjs dist/c5.gz 862301 48 7 dash,press,sieve,tree:hard,normal,two,duel,secure,profit dash:press,sieve,tree press:sieve,tree sieve:tree dash:dash sieve:sieve press:press tree:tree
$env:CTF_SAMPLES='1'
node research/phase6.2/league.mjs dist/strong.gz 862401 48 6 sieve,dash,press:hard,normal,duel,two,secure,profit,cut,learn dash:sieve,press,dash,safe sieve:sieve,press,small,orbit press:press,sharp,hedge,bold secure:duel,two,cut,profit,secure
Remove-Item Env:CTF_SAMPLES
```
