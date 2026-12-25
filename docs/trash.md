# 垃圾桶自動清空

刪除超過 30 天（`TRASH_DAYS`）的項目不再出現在「已刪除」，網頁和 iPhone 都一樣。

## 規則

- 天數用**刪除那筆交易的伺服器時間**（`receivedAt`）算：今天減刪除日 > 30 天就隱藏。剛好 30 天的還在。
- 還沒送到伺服器的刪除（pending）沒有時間，一律留著。
- 同一批連帶刪除（專案底下的任務）共用同一筆交易，一起到期。
- 網頁的搜尋結果「已刪除」也套同一個規則。

## 為什麼只是隱藏

交易日誌只能追加（`docs/sync-core-v0.md`：tombstone 永久保留），所以「清空」不寫任何交易，也不刪資料，只是畫面不列。好處：

- 不用新欄位，舊版 iPhone 核心不會因為不認得欄位丟整批交易。
- 真的刪錯了還救得回來：MCP 的 `restore_*` 工具、R2 備份都還在。

## 實作

- 核心：`src/core/settings.ts` 的 `trashExpired`／`inTrash`，`deletedItems`／`deletedEntityGroups` 多一個可選的 `TrashClock {today, date(txId)}`。沒給 clock 就不過濾（MCP 維持原樣）。
- 網頁：`trashClock()` 用 `txTimes`（交易 ID → receivedAt）和 `floatingNow()`。
- iPhone：`settingsData` 多帶 `today`（裝置當地日期），`deletionDates` 本來就有。
- 測試：`test/settings.test.ts` 的 trash 測試（30 天邊界、pending、沒有 clock）。
