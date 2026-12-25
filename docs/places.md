# 地點（原「附近」，2026-11-06 改名）

畫面、網址（`#/places`，舊的 `#/nearby` 自動轉過去）、程式識別名都叫 places；釘選過的「附近」與半徑設定會自動帶過來。

iPhone「更多 → 地點」：依現在位置，把有可做任務的地點標籤由近到遠排，上面地圖、下面清單。網頁不做這個畫面，只在標籤資訊裡設定地點類型。

## 地點類型

標籤種類是「地點」時，標籤資訊多一組「單一地點／連鎖店」（`place.chain`）。

- **單一地點**（家、公司）：用 `place.lat/lng` 算距離；下面一行「靠近：區 · 路名」是用座標反查地址（`CLGeocoder`），結果依座標（小數 4 位）存在手機的 UserDefaults，只查一次。沒有座標的放「沒有位置的地點」。
- **連鎖店**（全聯、7-11）：不用座標。iPhone 用 `MKLocalSearch` 搜 `place.query`（沒填就用標籤名稱），找半徑內最近的分店。先在 1.5 公里內搜，沒有才放大到整個半徑（大範圍時 Apple 地圖回傳的結果有限，可能漏掉最近那家）。半徑內沒有分店就放「沒有位置的地點」，顯示「附近沒有分店」。

`place` 欄位：`{address?, lat?, lng?, chain?: boolean, query?: string(≤100)}`。舊版核心不認得 `chain`／`query` 會丟掉那一筆交易；改地點類型本來就是單獨一筆，不影響其他修改。

## 規則

- 列出的地點：沒刪除、沒放棄、種類是地點（可繼承母標籤），而且有「可做」任務（`taskAvailability` 的 available）。子標籤的任務也算在母標籤裡。有（沒放棄的）子標籤、但自己沒有座標也不是連鎖店的標籤（例如「Locations」）只是分組：只列直接掛在它身上的任務（子標籤自己會列），沒有這種任務就不列，地圖上也不顯示。
- 半徑：500 公尺／1 公里／3 公里／10 公里，預設 1 公里，記在 `@AppStorage("places-radius")`。地圖畫半徑圈並縮放到整圈。圈外的地點地圖和清單都不出現（2026-11-05 使用者定案，原本清單有「N 外」一組），要看就把半徑放大。
- 距離 500 公尺內標綠色。點地圖標記，清單捲到那個地點；點清單地點名稱，地圖移過去。點任務開任務詳情。
- 位置權限只要「使用 App 期間」，只在打開這頁、下拉重新整理時讀一次（`requestLocation`），不在背景追蹤、不上傳。
- Info.plist 要有 `NSLocationWhenInUseUsageDescription`（在 Xcode 的 target Info 加，不手改 pbxproj）。

## 地圖上顯示的地點

地圖和清單都只出現「有可做任務」的地點（2026-11-03 使用者定案：沒有對應行動就不該出現，連鎖店的分店也一樣）。連鎖店最近的分店標「名稱 · 任務數」，半徑內其他分店用同樣樣式、淡色、只寫名稱，清單那一行寫「（附近還有 N 家）」。`placeEntries(..., {all:true})` 留著但目前沒有畫面在用。

## iPhone 標籤資訊（TagInfoView.swift）

入口三個：「地點」裡沒有位置的地點的「設定位置」、標籤清單長按、標籤頁右上 ⓘ。可改名稱、類型（一般／人物／地點／跟母標籤相同）、狀態、備註；類型是地點時多地點區塊：

- 單一地點：「用目前位置」（單次定位）、「搜尋地址」（`MKLocalSearchCompleter` 邊打邊找，選一筆填入座標與地址）、「移動地圖微調位置」（打開後地圖中央固定大頭針，拖地圖決定位置）、清除位置。
- 連鎖店：搜尋字（和標籤名稱一樣就不存）。
- 按「完成」才寫入，每個改到的欄位一筆交易；核心 `src/core/tag-edit.ts` 的 `tagEditOps` 驗證欄位、跳過沒變的值。
- 「用目前位置」或「移動地圖微調」改了座標後，地址用 `CLGeocoder` 反查成完整門牌（`PlaceResolver.streetAddress`）跟著換掉，不會留著舊地址；選了搜尋結果就關掉微調模式。

## 地址換座標（網頁，2026-11-05）

地址是主要依據，座標由地址算出。網頁沒有 Apple 的地理編碼，改由 Worker 的 `POST /v1/geocode`（`src/geocode.ts`，只收 device token）問 OpenStreetMap Nominatim，只送出地址文字。

- Nominatim 的自由文字搜尋找不到台灣門牌（實測台灣門牌回空），所以先拆成縣市、區、路段、門牌，用結構化搜尋：先帶門牌，找不到再只找路段，最後才用自由文字。縣的地址把鄉鎮市當 `city`、縣當 `county`，否則會跑到同縣別的鄉鎮的同名路。
- 依 Nominatim 使用規範（每秒最多 1 次、要快取）：同一個 Worker isolate 內的請求間隔 1.1 秒排隊，成功的回應用 Cache API 存 30 天（`politeFetch`）。跨 isolate 不保證，個人用量下夠用。
- Nominatim 找不到門牌時會回傳整條路（`category: highway`），這種結果標 `precision: 'street'`，網頁提示「只找到路段，位置可能偏差」。
- 網頁地址欄失焦且內容有變才查；查到就寫入座標，查不到座標不變並提示改用 iPhone 或手動輸入座標。「在地圖開啟」有地址就先用地址。
- 網頁地圖（`src/web/place-map.ts`，Leaflet＋OpenStreetMap 圖磚，2026-11-05）：單一地點的標籤資訊在地址下面有一張地圖，點地圖或拖大頭針就寫入座標，再用 `POST /v1/geocode/reverse` 反查門牌把地址換掉（提示「地址已依大頭針更新」；查不到門牌時地址不變）。連鎖店不顯示地圖。
  - `render()` 會整頁重畫，地圖是同一個常駐元素，每次重畫後搬進新的 `[data-place-map]` 插槽，不重建；拖大頭針期間延後重畫（`placeMapBusy`）。
  - CSP 的 `img-src` 加了 `https://tile.openstreetmap.org`（`public/_headers`）；圖磚請求帶 `strict-origin-when-cross-origin`。地圖右下角固定標示 © OpenStreetMap（使用規範要求）。
  - e2e 用 `context.route` 擋掉所有圖磚，不在測試裡打 OpenStreetMap。
- e2e（`web-place-kind-e2e.mjs`）用 `page.route` 假造 `/v1/geocode`，不打 OpenStreetMap。Nominatim 使用規範：每秒最多 1 次、要帶可辨識的 User-Agent。個人用量沒問題，不要拿來批次查。

同一輪修掉 iPhone 的同步漏送：`InboxModel.sync()` 在同步進行中被呼叫時原本直接略過，連續改多個欄位時最後一筆要等下一次觸發才送出；改成進行中就記一筆，跑完再同步一次。

## 實作

- 核心 `src/core/places.ts`：`placeEntries`（地點＋可做任務）、`placeLayout`（依距離分圈內／圈外／沒有位置）、`distanceMeters`（haversine）、`formatDistance`。
- iOS bridge：`placeEntries`、`placeLayout`；「更多」的目的地 `places`（數字＝有任務的地點數）。
- iOS `PlacesView.swift`：`PlaceLocator`（單次定位；UI 測試用 `GTD_TEST_LOCATION="lat,lng"` 固定位置，不跳權限框）、`PlaceResolver`（反查地址、找分店）、`PlacesScreen`。
- 網頁：`main.ts` 的 `placeKindEditor`。
- 測試：`test/places.test.ts`、`scripts/web-place-kind-e2e.mjs`、iOS App 的測試（不開源）（地點、設定位置、從標籤頁改標籤資訊；連鎖店會連 Apple 地圖）。

## 進入／離開提醒（PlaceReminders.swift）

全部在手機上，不經伺服器。「地點」頂端的「到附近時提醒」開關（預設關），打開時要通知權限和「永遠」位置權限（Info.plist 要有 `NSLocationAlwaysAndWhenInUseUsageDescription`）。

- 每個任務自己選（2026-11-06 起，取代原本每個地點的到達／離開開關）：任務的 `placeReminder` 欄位 `{when: 'arrive'|'leave', meters: 100|250|500}`，會同步；沒設就是到達時、250 公尺。任務有地點標籤時，網頁檢閱器和 iPhone 任務詳情才出現「地點提醒」。到了全聯只列「到達時」的任務，離開家只列「離開時」的任務。
- 監控對象：有可做任務的單一地點（有座標），加上連鎖店**釘選**的分店（「地點」連鎖店那一行的「釘選這家分店」，每家連鎖最多 3 間）。每個地點依任務要的距離各開一圈（id `<地點>@<公尺>`，一圈同時帶到達和離開的任務），依上次位置由近到遠取前 20 圈，`CLMonitor("GTDPlaces")`（名稱只能英數）。
- 沒釘選的連鎖店用到訪偵測（`startMonitoringVisits`）：停留時就近搜 150 公尺內有沒有那家，有就提醒；到訪只知道抵達，所以只提醒「到達時」的任務，要離開提醒得先釘選分店。
- 規則（`PlaceReminderPolicy`，單元測試 iOS App 的測試（不開源））：
  - 進入後排 2 分鐘後的通知；2 分鐘內離開就取消（開車經過、GPS 飄）。
  - 離開提醒只在真的進入過之後，延遲 3 分鐘，期間走回來就取消。
  - 同地點同方向 4 小時內只提醒一次；任務清單變了就不受限。
- 通知文字「到了 X」「離開 X 前」＋前 3 個任務（`等 N 項`）。文字在 App 開著時每 30 秒更新一次存起來，背景被叫醒只讀這份快取，不跑共用核心。
- 點通知打開那個標籤的任務清單。
- 限制：從多工畫面滑掉 App 後系統不會再叫醒；位置權限只給「使用 App 期間」時開關下方會提示去設定改「永遠」。
- UI 測試 `PlaceReminderUITests`：主機先 `xcrun simctl privacy <裝置> grant location-always <bundle id>`，`GTD_TEST_DWELL=3` 把停留縮成 3 秒，用 `XCUIDevice.shared.location` 移動位置。
