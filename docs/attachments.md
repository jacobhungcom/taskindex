# 任務附件

任務可以附照片和檔案。網頁在右側檢閱器的備註下面，iPhone 在任務詳情的備註下面。

## 規則

- 單檔上限 25 MB（`ATTACHMENT_MAX_BYTES`），一個任務最多 50 個。前端先擋，伺服器 `PUT /v1/attachments/<sha256>` 超過也回 413。
- 只有安全的點陣圖（png、jpeg、gif、webp、avif、bmp、ico）顯示縮圖；其他（含 SVG）一律當檔案下載，跟 Worker 的 `Content-Disposition` 同一份清單（`PREVIEW_TYPES`）。
- 照片上傳前壓縮（`COMPRESS_*`，網頁 `compressImage`、iPhone `AttachmentImage`）：長邊超過 2048 px 一律縮小並轉 JPEG 0.8；沒超過的只在轉完比較小時才換；iPhone 的 HEIC 一律轉 JPEG（網頁才看得到縮圖）。檔名改 `.jpg`。GIF（動畫）、SVG 不動。壓縮在大小檢查之前，所以 30 MB 的原始照片縮完在上限內也能加。重新編碼會拿掉 EXIF（含拍攝地點）。
- 同一個檔案（同 SHA-256）再加一次只留一筆，名字用新的。
- 移除只是從任務拿掉。檔案留在 R2，每日備份也會帶（`attachmentHashes` 掃整份日誌裡的雜湊）。
- 重複任務產生下一次時**不**複製附件（舊版 iPhone 核心不認得這個欄位，會丟掉整筆建立交易）。
- AI（MCP）：`get_task` 的欄位裡看得到附件的名稱、型別、大小；AI token 不能上下載附件（403）。

## 資料

任務欄位 `attachments`：`[{sha256, name, type, size}]` 或 `null`。整份清單是一個欄位，兩台裝置同時改時照一般欄位規則（HLC 大的贏、記衝突）。

寫入順序：先上傳檔案，成功後**另一筆交易**只寫 `attachments`。舊版核心不認得這個欄位時只會跳過這一筆，不會連帶丟掉同批的其他修改。

## 實作

- 核心：`src/core/attachments.ts`（驗證、`addAttachmentOps`／`removeAttachmentOps`、`formatBytes`、`isPreviewable`），`payload.ts` 驗欄位。
- 伺服器：`src/worker.ts` 上傳檢查大小與雜湊。
- 網頁：`src/web/attachments.ts`（算雜湊、上傳、帶 token 下載成 blob URL）；`main.ts` 的 `attachmentSection`、`addAttachments`、`openAttachment`。檔案可以從桌面拖進附件區塊。圖片點開新分頁，其他檔案直接下載。
- iPhone：`GTDCore` 的 `Store.uploadAttachment`／`attachmentFile`（快取在 Caches/attachments/<sha256>）；`AttachmentsView.swift` 用相簿（PhotosPicker）和檔案（fileImporter）加入，用 Quick Look 預覽。
- 測試：`test/attachments.test.ts`、`test/api.test.ts`（413）、`scripts/web-attachments-e2e.mjs`、iOS App 的測試（不開源）（系統的相簿／檔案選擇器 XCUITest 點不到，iPhone 的上傳要實機手動試）。
