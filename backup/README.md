# GitHub 私有加密備份

這個目錄是獨立 repo 範本。**只複製這個目錄的內容**到一個新的 private repo（名稱自取），包含 `.github/` 與 `.gitignore`。不要把正式 App 原始碼、`.dev.vars` 或任何私鑰一起複製。

## 第一次設定

1. 本機安裝 `age`（macOS：`brew install age`）。在 repo 外產生金鑰：

   ```sh
   age-keygen -o /tmp/taskindex-backup-identity.key
   age-keygen -y /tmp/taskindex-backup-identity.key
   ```

   把私鑰存入 1Password；保留獨立安全副本。公鑰 `age1...` 可以公開；私鑰不可進 Git／GitHub Actions。測試還原成功後由管理員清理暫存私鑰。
2. 在 App 設定「備份」區產生具名稱的備份 token（敏感操作，必要時重新驗證）。立即複製到 GitHub repo 的 Actions secret `GTD_BACKUP_TOKEN`；關閉／離開頁面後不再顯示。
3. 設 Actions variables：`GTD_URL=https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev`、`AGE_RECIPIENT=age1...`。repo 必須 private，Actions 允許 workflow 寫入 contents。
4. 確認 `.github/workflows/backup.yml` 在預設分支，手動 Run workflow 一次。它使用 Node 22 與系統 age，不需要 npm install。每天 UTC 20:00（台北 04:00）執行；GitHub 排程可能延遲，失敗請看 Actions。工作流不會收到私鑰。
5. 檢查 `data/` 只有 `.age` 密文，`state/cursor.json` seq 前進，`state/skipped.json` 是否為空。Action 失敗時不 commit。手動下載並解密演練一次，驗證金鑰可用。

## 資料與重試

- `data/tx/<from>-<to>.jsonl.gz.age`：增量交易，保留原 seq、deviceId、HLC、parents、receivedAt。先 gzip 再 age。
- `data/snapshot/latest.json.gz.age`：可獨立還原的完整交易日誌，格式 `gtd-transactions-v1`。每次有新交易，額外重新讀取全量以建立快照；避免在工作目錄保存明文或要求 Action 持有私鑰。拉取固定在開始時的 head，後到交易下次處理。
- `data/attachments/<sha>.age`：新附件下載時檢查 SHA-256，已存在則跳過。現有核心尚無專屬附件欄位；伺服器保守掃描歷史 payload 中的 SHA-256 值，包含刪除與覆蓋前的版本；演練以備註中的 SHA-256 記錄引用。
- 單一附件 **大於 50 MiB（52,428,800 bytes）**跳過，記在 `state/skipped.json`；這些檔案須另外保存，否則還原不完整。缺失或雜湊不符則整次失敗，不前移 cursor。
- `state/cursor.json` 最後寫入；中斷重試可重寫相同範圍。分段重疊時還原要求相同 seq 的內容完全一致。
- 沒有新交易不重加密快照，避免 age 的隨機性造成每天空 commit；新附件仍會檢查。state 只含 seq／跳過的 sha 與大小，檔名與大小仍是可見的 metadata。
- 本機測試可用 `BACKUP_DIR=/tmp/...` 指定輸出目錄。正式設定換公鑰時應建立新備份 repo／目錄並從 seq 0 重新拉取；舊檔不會自動換金鑰。
- Action concurrency 防止排程重疊；本機同一目錄請只跑一個 pull。勿手動修改／刪除 state 或密文。跨機器同時 push 發生衝突時先停下檢查，不使用 force push。

## 還原（完全不連正式 App 寫入）

在 repo 外的工作目錄操作，以環境變數指定**私鑰檔案路徑**：

```sh
export AGE_IDENTITY_FILE=/安全位置/taskindex-backup-identity.key
node /備份repo絕對路徑/restore.mjs \
  --dir /備份repo絕對路徑 \
  --output /tmp/taskindex-restore-本次唯一名稱/transactions.jsonl \
  --attachments-dir /tmp/taskindex-restore-本次唯一名稱/attachments \
  --replay
```

`--output` 必填，拒絕寫入備份目錄與目前工作目錄，拒絕覆蓋已存在檔案。也支援 `AGE_SECRET_KEY`（私鑰內容），會暫存在系統 tmp 的 mode 600 檔案；建議使用路徑方式，避免不必要的暫存副本。不要在終端指令中直接貼私鑰。

還原會解密快照與全部增量，按 seq 去重與排序，拒絕沒有備份、少於已提交游標、缺號、相異同 seq、重複 ID、缺少 parents；輸出 JSONL 與交易／任務／最大 seq 統計。`--replay` 額外列 task/project/tag/folder 數；`--attachments-dir` 同時解密附件並驗 SHA-256。沒有這個參數就只輸出交易。

`replay.mjs` 是從 App 共用 `src/core/state.ts` 打包的唯讀核心，隨範本一起複製；核心有更新時，由主專案用已安裝的 esbuild 重新產生：

```sh
node --input-type=module -e "import {build} from 'esbuild';await build({entryPoints:['src/core/state.ts'],bundle:true,platform:'neutral',format:'esm',outfile:'backup/replay.mjs'});"
```

取得明文後，先依主專案 `docs/backup.md` 還原到全新的測試使用者，檢查數量、10 筆欄位與附件。**本腳本沒有上傳或覆蓋正式資料功能。**
