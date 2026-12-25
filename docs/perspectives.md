# 檢視（Views，原「透視 Perspectives」）

2026-11-06 起畫面上叫「檢視／Views」，網址 `#/views/<id>`（舊的 `#/perspective/<id>` 自動轉過去）。資料類型、MCP 工具名（`create_perspective` 等）和程式識別名維持 perspective，因為交易日誌只能追加、AI 也在用這些工具名。

自訂透視＝存起來的一組篩選規則＋顯示方式，出現在左側按鈕列。規則編輯器有即時預覽。

## 資料

`perspective` 是同步核心的一種實體（跟任務一樣走交易日誌，網頁、MCP 共用）。欄位：

| 欄位 | 內容 |
|---|---|
| `name` | 名稱 |
| `icon` | 圖示名稱（≤32 字元，網頁對照 `src/web/icons.ts`） |
| `color` | `#RRGGBB` |
| `rank` | 側欄排序 |
| `rules` | 規則樹 `{match:'all'\|'any'\|'none', conditions:[條件或巢狀規則]}`（`none`＝排除，條件都不符合才算），最多 4 層、每層 50 條 |
| `display` | `{group?:'project'\|'tag'\|'due'\|'none', sort?:'outline'\|'due'\|'name', layout?:'outline'\|'flat'}` |

條件型別（`src/core/perspective-rules.ts` 驗證，`src/core/perspective.ts` 判斷）：

- `availability`：`firstAvailable`／`available`／`remaining`（預設）／`everything`。只讀最上層，套用到整個透視。收件匣的可行任務都算「第一個可行」。
- `inbox`、`project`（含子任務）、`folder`（含子資料夾）、`tag`（含子標籤）
- `tagKind`（一般／人物／地點，依繼承後的有效類型）、`untagged`
- `flagged`、`due`（`withinDays`：今天起 N 天內到期，含逾期）、`noDue`、`planned`（N 天內計畫，含過去）、`deferred`（是否延後到未來）
- `status`（任務自己的狀態）、`completed`（最近 N 天完成）、`estimate`（預估 ≤ N 分鐘）、`text`（名稱或備註包含，不分大小寫）
- 規則裡有 `completed` 或 `status` 完成／放棄、又沒寫 `availability` 時，預設看全部（everything），否則預設剩餘（remaining）。

結果依大綱順序：收件匣，再依專案 rank。

## 分階段

1. 第一階段：網頁把現在的「檢視選項」存成透視（範圍＋可行性），左側按鈕列顯示，透視資訊可改名稱／圖示／顏色。MCP：`list_perspectives`、`perspective_tasks`、`create_perspective`、`update_perspective`、`delete_perspective`、`restore_perspective`（0.8.0）。
2. 第二階段：完整規則編輯器（任一／全部、群組、新增條件選單、即時預覽、分組與排序）。

## 範圍呈現規則

- 點側欄資料夾、專案、標籤，只與透視結果取交集；再點同一項解除範圍。快速點兩次不離開透視。側欄 `⋯` 的「打開專案頁／打開資料夾／打開標籤」及命令面板可直接導覽。
- 範圍 chip 顯示「範圍：名稱 ×」。標頭逾期數限範圍內，側欄透視徽章仍計整份透視。
- 依專案分組時，單一專案範圍只保留一列可收合的專案標題與資訊入口；祖先資料夾只在標頭路徑出現。資料夾範圍從直接子項開始；未選範圍則保留完整資料夾樹。其他分組方式維持原設定。
- 資料夾、專案、任務共用相對根深度，每階桌面 24px、767px 以下 16px。任務母子深度再加在專案基準上；直接開資料夾亦適用。被省略的祖先折疊狀態不應隱藏範圍內專案。
- 透視資料夾範圍含多個可新增任務的專案時，頂部新增列提供可見目的地選擇（含子資料夾專案），預設為大綱順序第一個專案。同一範圍內保留選擇與文字草稿，換範圍重新決定；只有一個專案時維持固定提示。直接資料夾頁的新增規則不變。
- 標籤範圍或依標籤分組時，若最近母任務未出現在該結果分組，子任務維持第一層，名稱上方顯示 11px 淡灰「母任務 ›」。提示不另占清單列、不計入件數，也不導覽到母任務。

## iPhone 呈現

- 新增與編輯（2026-11-06）：「更多」最下方「新增檢視」，或檢視標題旁 ⓘ 的「編輯檢視」。可改名稱、圖示、顏色、顯示（可行性）、規則（全部／任一／都不符合，條件與巢狀群組最多四層）、分組／排序／版面，下方即時顯示符合幾個任務；編輯時可刪除。畫面在 不開源的 iOS App 程式。驗證、計數和寫入都走共用核心 `src/core/perspective-edit.ts`（`viewCheck`／`viewSaveOps`），跟網頁寫一樣的欄位；文字用核心 `moreMessages` 的 `editor.*`（網頁也從那裡讀）。測試 iOS App 的測試（不開源）、`test/perspective-edit.test.ts`。

- 與網頁共用 `src/core/perspective-view.ts` 的分組、排序、平鋪葉節點、母子深度及母任務提示。日期界線與文字比較由呼叫端提供，不在 Swift 另寫透視規則。
- 專案分組的資料夾用灰色小節，專案標題可收合，ⓘ 開既有專案資訊。固定資料夾／專案範圍省略重複祖先；每階 16pt，accessibility 字級每階 8pt。標籤分組保留任務的專案來源。缺席母任務以可縮放 caption 顯示，不占額外任務、不計件數、不導覽。
- 標題下顯示唯一任務數與專案數；收合不減少件數。規則全文由標題旁 ⓘ 開啟，逾期提示保留。本輪沒有額外範圍選擇器。
- 從透視按＋，以命中結果的大綱順序提供尚有效的專案目的地；單一專案預設該專案，多專案預設第一個並可選擇，切換保留輸入草稿。沒有有效專案時回到既有收件匣新增流程；不推導或帶入標籤／旗標條件。
- 所有 TaskRow 的備註文字改成次要資訊行末的共用 `file` 圖示，保留 VoiceOver 標籤；完成圓圈、⋯、padding 與 compact 模式維持原設定。
