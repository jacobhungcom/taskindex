# 用詞對照（介面 ↔ 資料欄位 ↔ GTD ↔ 專案管理）

2026-11-10 定案（Claude、Codex、Grok 討論，使用者確認）。改介面文字、MCP 說明、iPhone 字串時以這份為準。

原則：介面用 GTD 用詞；專案管理術語（FS、Lag、SNET）只放滑鼠提示與說明。**資料欄位不改名**：交易日誌只能追加，舊名永遠存在；改的是畫面文字。

## 日期

| 中文介面 | 英文介面 | 資料欄位 | 意思 | GTD | 專案管理 |
|---|---|---|---|---|---|
| 延後日 | Defer | `deferAt` | 這天之前不能做，也不出現在可做清單 | Defer Date | 開始時間不早於（SNET） |
| 計畫開始 | Planned start | `plannedAt` | 打算哪天開始；不藏任務 | Planned Date | Start（排程開始） |
| 計畫結束 | Planned end | `plannedEndAt` | 打算哪天做完；時間軸長條畫到這天 | （沒有） | Finish（排程結束） |
| 到期日 | Due | `dueAt` | 最後期限，過了就逾期 | Due Date | 完成時間不晚於（FNLT） |
| 完成日／放棄日 | Completed／Dropped | `completedAt`／`droppedAt` | 實際完成／放棄 | Completed／Dropped | Actual Finish |
| 里程碑 | Milestone | `milestone`（true） | 時間軸畫成菱形 | （沒有） | Milestone |

- 時間軸長條：計畫開始（沒有就延後日）→ 計畫結束（沒有就到期日）。延後日早於長條起點時畫細線；到期日是紅色日曆圖示（`calendar-clock`）；只有到期日的任務畫一天長條＋紅色日曆；里程碑畫在 計畫結束 → 到期日 → 計畫開始 → 延後日 中第一個有填的那天（`src/core/timeline.ts` 的 `taskDates`）。
- 逾期只看到期日。早／晚完成也只跟到期日比。
- 前置任務檢查：開始＝計畫開始，沒有才用延後日；結束＝計畫結束，沒有才用到期日；已完成用完成日（`src/core/dependencies.ts` 的 `dependencySpan`）。

## 結構與關係

| 中文介面 | 英文介面 | 資料 | 備註 |
|---|---|---|---|
| 任務 | Task | `task` | 英文統一 Task（不用 Action）；GTD 的「下一步 Next action」保留 |
| 子任務／母任務 | Subtask／Parent task | `location.kind = task` | 不叫摘要任務 |
| 專案 | Project | `project` | |
| 依序／並行／單一動作清單 | Sequential／Parallel／Single Actions | `kind`：`sequential`／`parallel`／`singleActions` | 不用「循序」「平行」 |
| 前置任務／後續任務 | Predecessors／Successors | `dependsOn` | 類型中文白話（完成後開始），旁附縮寫（FS） |
| 完成後 N 天開始 | Start N days after finish | `lagDays` | 負數＝提前（Lead） |
| 等待中 | Waiting | 名為 Waiting／等待 的標籤 | `isWaitingTask` |
| 標籤 | Tags | `tag` | 情境只放說明 |
| 計時（標籤種類） | Timer | `kind = timer`、`timerUrl` | 啟動 Stepwise；按鈕叫「開始計時／Start Timer」 |
| 連結 | Link | `url` | 不用「網址／URL」：也能放 App 連結 |
| 檢視 | Views | `perspective` | |
| 回顧、回顧間隔（天） | Review、Review every (days) | `reviewIntervalDays` | |
| 詳細資料（右側面板） | Inspector | — | 中文不用「檢閱器」 |
