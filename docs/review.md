# 回顧（Review）

2026-11-01 定案。每週回顧的規則放在共用核心，網頁、MCP、之後的 iPhone 共用。

## 欄位（專案）

| 欄位 | 型別 | 意義 |
|---|---|---|
| `reviewRule` | 重複規則或 null（2026-11-03 加） | 回顧頻率，跟重複任務的 `repeat.rule` 同一種格式（`freq` 限 daily／weekly／monthly／yearly），例如 `{freq:'weekly',interval:2,weekdays:[5]}`＝每兩週的週五 |
| `reviewIntervalDays` | 正整數或 null（已存在，舊欄位） | 沒有 `reviewRule` 時才看：整週數讀成每 N 週，其他讀成每 N 天；null 視為每週 |
| `lastReviewedAt` | `YYYY-MM-DD` 或 null（新） | 上次回顧日，只由「標記已回顧」寫入 |
| `nextReviewAt` | `YYYY-MM-DD` 或 null（新） | 下次回顧日；可手動改 |
| `reviewOff` | boolean 或 null（新） | true＝這個專案不回顧；null／false 照常回顧 |

日期只記日，不記時間。`reviewIntervalDays` 為 0 的舊值也視為 7 天。

## 規則

1. **該回顧的專案**：未刪除、狀態是「進行中」或「暫停」、`reviewOff` 不是 true，而且 `nextReviewAt` ≤ 今天。完成、放棄、關掉回顧的不算。
2. **沒有 `nextReviewAt` 的專案視為今天該回顧。** 匯入的舊專案都會一次出現；要不要分批設起始日是第 6 步請使用者決定，不在程式裡猜。
3. **新建專案**：網頁與 MCP 建立專案時一併寫 `nextReviewAt = 今天 + 7`（共用核心 `newProjectReviewOps`），**跟建立專案分成兩筆交易**：舊版 iPhone 的核心不認得回顧欄位，會整筆丟掉，分開寫才不會連專案一起不見。iPhone 之後接上同一個函式；在那之前 iPhone 建的專案沒有這個欄位，依第 2 條視為該回顧。
4. **標記已回顧**：同一筆交易寫 `lastReviewedAt = 今天`、`nextReviewAt = 規則在今天之後的下一天`（核心 `nextDay`，跟重複任務同一套）。每週沒選星期幾＝從今天起算 N 週。
5. **改頻率**不會自動移動 `nextReviewAt`；下次標記已回顧才用新頻率。編輯器網頁和 iPhone 共用核心 `reviewRuleEditOps`。
6. **排序**：`nextReviewAt` 早的在前（沒有值的最前），相同時照專案在資料夾樹的順序。
7. **重複專案**：產生下一個專案時複製 `reviewRule`、`reviewIntervalDays` 和 `reviewOff`，不複製 `lastReviewedAt`、`nextReviewAt`。下一期跟完成寫在同一筆交易，為了舊版 iPhone 先不寫 `nextReviewAt`，所以下一期依第 2 條當天就待回顧；所有 iPhone 都換上新核心後再補。
8. **不回顧**（2026-11-03 加）：`reviewOff = true` 的專案永遠不出現在回顧清單、不算進徽章；`nextReviewAt` 與週期保留不清掉，只是隱藏。重新打開時寫 `reviewOff = false` 並同一筆交易把 `nextReviewAt` 設成今天，當天就會輪到。重複專案複製 `reviewOff`。
9. 「今天」一律由呼叫端傳入（核心禁止讀時鐘）；伺服器端（MCP）用台北時間的日期，跟 `src/core/created.ts` 的 `taipeiFloating` 一致。

## 實作位置（第 2 步）

- 核心：`src/core/review.ts`（`reviewProjects`、`markReviewedOps`、`newProjectReviewOps`、`reviewOffOps`），欄位驗證在 `src/core/payload.ts`。
- MCP：`mark_reviewed`；`create_project`／`update_project` 可帶 `nextReviewAt`、`reviewOff`（設 false 時同時把下次回顧設成今天）；`overview` 回 `reviewDue`，`details:true` 另回 `review` 清單。
- iPhone 的 `core.js` 已重新打包，手機要重新安裝才認得新欄位。

## 介面（第 3 步，2026-11-03 完成）

實作在 `src/web/main.ts`（`startReview`、`reviewBar`、`reviewSection`），e2e 是 `scripts/web-review-e2e.mjs`。按側欄「回顧」時把當下該回顧的專案排成固定佇列，標記後不重排，「第 x／y」才不會跳；回顧中的畫面就是那個專案的頁面，上方多一條回顧列；離開到別的檢視就結束回顧。佇列跑完或沒有待回顧的專案時顯示 `#/review` 頁。網頁新建專案時，另開一筆交易寫 `nextReviewAt`（同第 3 條）。


- 側欄「回顧」，徽章是該回顧的專案數。
- 一次顯示一個專案；上方回顧列：「第 x／y 個專案 · 每 N 天回顧 · 上次回顧 M/D」、「標記已回顧」（⇧⌘R）、上一個／下一個。標記後自動跳下一個。
- 專案資訊加回顧區塊：「回顧這個專案」開關、下次回顧（可改）、頻率（每 N 天／週／月／年；週可選星期幾；月可選幾號或第幾個星期幾）、上次回顧（唯讀）。開關關掉時隱藏下面幾列。
- iPhone：專案頁標題列「回顧 N」與「更多」清單進入；回顧列在底部（上一個／下一個／標記已回顧），返回鍵變「結束回顧」。實作在 不開源的 iOS App 程式，UI 測試 `ReviewUITests`。
