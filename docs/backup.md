# 備份與還原（S4）

三層備份：R2 每日快照、R2 時間點還原、選用的 GitHub 加密異地備份。異地備份的設定見 [範本 README](../backup/README.md)。

## 第 3 層的排程與檢查

- 第 3 層（選用）：照範本 README 建一個 private backup repo，GitHub Actions 每天拉一次加密備份，每次約 30 秒。
- 排程設在台北 04:00，但 GitHub 排程常延後數小時。時間不是 04:00 不代表故障，看當天有沒有一筆成功即可。
- 檢查方式：`gh run list -R <你的帳號>/<你的 backup repo>`；網頁「設定 → 裝置與連線」的備份區顯示「上次 R2 備份」與「上次外部備份拉取」。
- 為何保留第 3 層：第 1、2 層與正式資料都在同一個 Cloudflare 帳號，帳號被鎖或停用時會一起失效；第 3 層是唯一在 Cloudflare 之外的備份。

## 三層與匯出

| 層 | 格式與時間 | 保留 |
|---|---|---|
| 1：DO PITR | SQLite SQL／KV 的時間點書籤 | Cloudflare 最近 30 天，實際可用性部署後驗證 |
| 2：R2 | 台北 03:30（UTC `30 19 * * *`），只處理 `BACKUP_USERS=['me']` | 全量交易快照 365 天；增量永久 |
| 3：GitHub private | 台北 04:00（GitHub 常延後數小時），age 公鑰加密交易與附件 | repo 全歷史，自行管理容量 |
| 匯出 | 設定頁下載完整 JSONL 與 task/project/tag 三份 BOM CSV，有筆記時加 `ai-notes.md` | 使用者自行保存 |

R2 沿用 `gtd-attachments` bucket，前綴 `backups/<userId>/`。`tx/YYYYMMDD-fromSeq-toSeq.jsonl.gz` 只含上次成功 seq 之後的交易；`snapshot/YYYYMMDD.json.gz` 是 `{format:'gtd-transactions-v1',transactions:[...]}` 的完整交易日誌，可單獨 replay 還原，不含 token／登入秘密。日期依 UTC。沒有新交易仍寫當日快照；同日手動執行會更新當日快照。顯示的大小是最後一次成功執行所寫物件的 gzip bytes 總和，不是 bucket 總大小。

`ai-notes.md` 是「給 AI 的筆記」目前的文字，每天覆蓋同一個檔案（規則見 [ai-notes.md](ai-notes.md)）。

全部 R2 寫入與舊快照清理完成才更新 DO 的 `backup-info`（seq／at／size／objects）。失敗保留上次成功游標，記「備份失敗」安全事件並走 S3 security webhook；成功不通知。附件留在原 R2 key，不重複複製到 R2 備份。備份不會修改既有交易與附件；新增備份 metadata、安全事件及清理到期備份快照屬預期維護。

`POST /admin/backup/run?userId=<id>` 需管理員 token，可手動執行；預設 `me`。回傳本次物件 key／size 及成功游標。**只能手動測試新使用者，不能把測試交易寫進 me。**

```sh
# 變數由操作人員在終端安全設定；勿貼 token 到聊天或版本庫。
curl --fail-with-body -X POST "$GTD_URL/admin/backup/run?userId=restore-source-test" \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' -d '{}'
```

## 備份 token 與匯出權限

- `kind: backup` 只可 GET `/v1/tx`、`/v1/backup/attachments` 與 `/v1/attachments/<sha>`；其他受保護路由 403，包含 MCP／WS／寫交易／HEAD 附件。作廢後 401；never_expire 固定開啟，不能改成自動到期。
- 設定頁命名、一次顯示、複製與作廢沿用裝置管理；新增備份 token 需最近 10 分鐘驗證。管理員 `/admin/tokens` 也接受 backup。
- 設定頁顯示 R2 最近成功時間與大小，以及 backup token 的最大 last_used_at（沿 S3 最多每 10 分鐘觸碰一次；首次建立也會 stamp，尚未拉取時可能顯示建立時間）。不是一次外部備份完整成功的證明，要同時查看 Action。
- 附件列表依歷史 payload 的 SHA-256 字串保守收集，包括刪除、覆蓋舊值；按 sha 排序，以 `after=<sha>&limit=100` 分頁（上限 500），回 `attachments:[{sha256,size}]`、`hasMore`、`cursor`；size null 代表找不到原檔。核心暫無附件專用欄位，不修改核心。
- 匯出 POST `/v1/account/export` 只收 me 的 device，先檢查 10 分鐘重新驗證。JSON 回傳四份檔案（有筆記時五份），前端分別下載。瀏覽器需允許多檔下載。JSONL 包括刪除與全部因果 metadata；CSV 僅未刪除項目，含名稱、狀態、專案完整資料夾路徑、標籤、四日期、旗標、預估與備註。CSV 依 RFC 4180 跳脫並附 BOM，公式起始字元補單引號，避免 Excel 執行公式。

## PITR 唯讀書籤與管理員手動復原

適用最近 30 天程式誤寫，且需要回到整個 DO 的舊狀態。會一起回復登入、token、安全紀錄及其他 SQL/KV，並不只還原任務。**PITR 不能把 me 的歷史直接套到另一個新 DO**；到新使用者比對請用下節 R2／GitHub 交易還原。現有程式完全不提供自動 PITR 還原端點。

依 [Cloudflare SQLite Storage API](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)，書籤限最近 30 天；實際套用須在目標 DO 呼叫 `onNextSessionRestoreBookmark()`，下次重啟生效，通常接 `ctx.abort()`。這不是 D1，勿使用 `wrangler d1 time-travel restore`。本機 runtime 若回 501「PITR unavailable」，代表**只能部署後測**；其他驗收不能據此宣稱正式 PITR 已驗證。

先確認：停止所有寫入來源與 Cron，保存目前第 2／3 層備份、密鑰與當前版本；記錄 userId、DO ID、目標 UTC 時間與受影響登入設定；先在測試 DO 演練，取得使用者對正式資料回滾的明確同意。

可直接貼的**唯讀查詢**：

```sh
# 先設 GTD_URL、ADMIN_TOKEN、PITR_AT（例 2026-10-21T01:00:00Z）、PITR_USER。
curl --fail-with-body --get "$GTD_URL/admin/pitr/bookmark" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  --data-urlencode "userId=$PITR_USER" --data-urlencode "at=$PITR_AT"
```

真正還原沒有現成 CLI 指令。管理員需另外審閱一次性的維護版本，由**非公開的 RPC／service binding 操作**明確指定 DO，不能加回公開 HTTP 路由。以下只是維護方法範例，**未加入本專案可執行程式**：

```ts
// 僅在經批准的一次性維護版本中加入目標 DO，經私有 binding 呼叫一次。
async operatorRestore(bookmark: string, confirmation: string) {
  if (confirmation !== 'I_APPROVE_THIS_EXACT_DO_ROLLBACK') throw new Error('not confirmed');
  const undoBookmark = await this.ctx.storage.onNextSessionRestoreBookmark(bookmark);
  // 操作端須先收到並安全保存 undoBookmark，再明確要求該 DO 重啟。
  return { undoBookmark };
}
// 操作人員保存 undoBookmark 後，由另一個私有維護 RPC 呼叫：
// this.ctx.abort('Approved manual PITR');
```

維護版本不得在 constructor 自動套書籤（重啟會反覆執行）。先保存 undoBookmark，再重啟、核對資料／登入／備份游標、立刻移除維護方法，重新檢查 token 與外部備份進度；必要時人工使用 undoBookmark 撤回。任何部署、正式還原與回復寫入都另行確認，不是本輪自動動作。

## 第 2／3 層還原到全新使用者

1. 保留原備份，建立本次專用 tmp 目錄。第 2 層下載選定全量快照並 `gzip -dc <檔案>`，讀 `transactions`；若要更新至該日後的 seq，再按檔名與 seq 接增量，驗證重疊相同、沒有缺號。第 3 層執行 `backup/restore.mjs --replay`（見 README），取得 JSONL 與解密附件。
2. 管理員用 `/admin/tokens` 建 `userId: restore-test-<唯一值>, kind: device`；先 GET `/v1/tx` 確認 head=0；非零就停止並另選新 ID。來源永遠保留。
3. 先把附件以新 device 的 `PUT /v1/attachments/<sha>` 上傳新使用者 key，再把交易按 seq 排序、每批至多 500 筆 POST `/v1/tx`。body 只用 id／hlc／parents／requestId／payload，不能信任外部傳入 deviceId；一般寫入 API 會重新記錄此次還原 deviceId 與 receivedAt。原備份仍保留原始 metadata，不要把還原後 transport metadata 當成原證據。
4. 拉取測試使用者全部交易，用共用 replay 比對 `entities`、conflicts、各種類數量、10 筆抽樣欄位（包含版本 seq、HLC、txId）、刪除／重複／標籤及附件雜湊；transport 的 deviceId／receivedAt 預期不同。若需完全保留原 transport metadata，必須另外設計離線匯入工具，本輪不提供。
5. 沒有自動切換到正式使用者的功能。演練完成保留證據；正式替換、重新配對裝置、token 重建另行規劃和批准。

## 本機演練

完整流程 `E2E_PORT=8798 bash scripts/e2e-all.sh`，新增 backup-drill（1 次）與 web-backup-e2e（2 次），每支使用全新資料庫。獨立執行時，先用全新 `--persist-to` 開本機 Wrangler，再給腳本相同 `E2E_PERSISTENCE`、BASE_URL 與本機 ADMIN_TOKEN。

`backup-drill.mjs` 只接受 localhost／127.0.0.1，建立唯一來源與 `restore-test-*` 使用者；含附件、重複規則、刪除、資料夾、專案、標籤、12 任務。手動備份後用 Wrangler **--local** 讀模擬 R2，驗 gzip；再用測試 age 金鑰跑增量、無變更、第二次增量與 restore --replay，實際重寫新使用者後逐欄比對。測試金鑰／明文／密文只在系統 tmp，不進 repo。
