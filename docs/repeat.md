# 重複任務

規格第 5 項的決定照做。程式：`src/core/repeat.ts`（規則、下一期）、`src/core/state.ts`（合併規則）、`src/user-log.ts`（MCP 寫入時產生下一期）、`src/web/main.ts` `setTaskStatus`（網頁勾完成時產生下一期）。

## 欄位

任務與專案的 `repeat`（`null` 或物件）：

| 欄位 | 內容 |
|---|---|
| `series` | 系列 ID：第一個任務的 ID（不得含 `~`） |
| `occurrence` | 第幾期，第一個是 0 |
| `rule` | `{freq:'minutely'\|'hourly'\|'daily'\|'weekly'\|'monthly'\|'yearly', interval:1..999, weekdays?:[0..6]（weekly，0＝週日）, monthDays?:[1..31, -1]（monthly，-1＝月底，可多個）, monthWeek?:{ordinal:1..5\|-1\|-2, day:0..6\|'day'\|'weekday'\|'weekend'}（monthly，第幾個星期幾）}`；舊資料的單一 `monthDay` 仍可讀 |
| `method` | `fixed`（照到期日排程）或 `fromCompletion`（從完成那天起算） |
| `catchUp` | 只用於 fixed：錯過的期數直接跳到今天以後的第一期 |
| `until` | `YYYY-MM-DD`，下一期晚於這天就不再產生 |
| `basedOn` | `due`／`defer`／`planned`：哪個日期跟著排程走，其他日期保持間隔（沒有那個日期就依序用到期→延後→計畫） |
| `count`、`made` | 做滿 `count` 次就停；`made` 是已產生的期數（錯過跳期不算） |

## 下一期

- 勾完成**或放棄**時，同一筆交易裡建立下一期，ID 固定是 `<series>~<occurrence>`。兩台離線裝置各自勾完成，算出同一個 ID，同步後是同一筆；核心記一筆衝突「兩台裝置都產生了這一期重複任務，已合成一筆」。
- 錨點日期：到期日，沒有就延後日，再沒有就計畫日；三個日期一起平移，時間不變。都沒有日期時，下一期設延後到下一期那天 00:00。
- 複製：名稱、備註、位置、旗標、預估時間、排序、標籤；母任務與專案連同底下所有任務（狀態重設為進行中），子項 ID 是 `<下一期 ID>/<大綱路徑>`（例 `trip~1/0.0`）。
- 分鐘／小時：在日期時間上加；從完成時間起算時小時四捨五入到整點。
- `fromCompletion` 兩台在不同天勾完成：日期欄位取較早的值（較早完成為準），記衝突「這一期在兩台裝置都勾了完成，以較早完成為準」。這是唯一不照 HLC 的例外，只在建立下一期的那筆 create 生效。
- 下一期已存在就不再建。被刪掉的下一期：別台裝置的 create 不會讓它復活（create 不動 deleted）；本機重新勾完成（例如按了復原再勾）會 restore。
- 網頁勾完成的「復原」會刪掉這次產生的下一期。
