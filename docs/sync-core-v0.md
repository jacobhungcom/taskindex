# 同步核心 v0 ＋ MCP 設計

2026-10-18。依據：規格第 2、5、6、7 項。這份是「這一輪要做什麼」，規格是「最終要長什麼樣」。

## 範圍

| 這輪做 | 留到之後 |
|---|---|
| 交易 payload 格式 v1 | 重複任務、固定 ID 的下一期 |
| HLC 與並發判斷 | 移動造成迴圈、刪母改子救回 |
| 任務、專案、資料夾、標籤的基本欄位 | 排序編號（rank） |
| 標籤加入／移除（加入贏） | 附件欄位、提醒、地點、透視 |
| 刪除與復原（tombstone，永久保留） | （衝突處理已於 2026-11-12 完成，見第 4 節末） |
| 衝突清單（2026-11-12 起可保留或改用，見第 4 節末） | 撤銷整批 AI（要另存修改前的值） |
| 組回目前狀態（materialize） | 快照與壓縮 |
| MCP：查、新增、修改、完成、刪除、復原 | OAuth、JavaScriptCore 驗證 |

## 1. 核心放哪、規則

- `src/core/`：純 TypeScript。**禁止**：import `cloudflare:*`、Node 模組、`Date.now`、`new Date()`、`Intl`、`localeCompare`、`Math.random`。時間和亂數一律由呼叫端傳入。
- 比較字串用 `<`／`>`（UTF-16 code unit），不要用 locale 比較。
- 有一個測試掃 `src/core/**` 的原始碼，出現上面的禁用字就失敗。
- `src/protocol.ts` 不變；核心的型別放 `src/core/types.ts`。

## 2. HLC

字串格式：`<毫秒 13 位補零>.<計數 4 位補零>.<deviceId>`，例如 `1760780000000.0003.dev-abc`。直接用字串比大小就是 HLC 順序（deviceId 當同時間的決勝）。

- `nextHlc(last, nowMs, deviceId)`：照標準 HLC 規則前進。
- 時鐘偏差（規格第 5 項）：`nowMs` 由呼叫端給。伺服器端寫入（MCP）用伺服器時間；網頁的時鐘跟伺服器差超過 5 分鐘時，會依伺服器時間校正；收到的 HLC 比現在晚 5 分鐘以上就不拿來接續。

## 3. 交易 payload v1

伺服器不解讀 payload，只有核心解讀。

```ts
type Payload = { v: 1; ops: Op[] };
type Entity = 'task' | 'project' | 'folder' | 'tag';
type Op =
  | { op: 'create'; entity: Entity; id: string; fields: Record<string, unknown> }
  | { op: 'set'; entity: Entity; id: string; field: string; value: unknown }
  | { op: 'delete'; entity: Entity; id: string }
  | { op: 'restore'; entity: Entity; id: string }
  | { op: 'tagAdd'; taskId: string; tagId: string }
  | { op: 'tagRemove'; taskId: string; tagId: string };
```

- 一筆交易可以有多個 op，例如建專案加 5 個任務（規格第 6 項：AI 一次請求全有或全無，靠伺服器的整批寫入）。
- `create` 的每個欄位，都當成一次 `set`（同一個 HLC）。
- 不認得的 `v`、`op`、`entity`、欄位：整筆交易的效果跳過，列進衝突清單，原因寫「格式不支援」。之後做資料格式版本時再細分（規格第 7 項）。
- **位置是一個欄位**（規格第 5 項）：`location = { kind: 'inbox' } | { kind: 'project', id } | { kind: 'task', id }`，整個一起比。

### 欄位（v0）

| 實體 | 欄位 |
|---|---|
| task | `name`、`note`、`location`、`deferAt`、`plannedAt`、`dueAt`、`completedAt`、`flagged`、`estimateMinutes` |
| project | `name`、`note`、`folderId`、`status`（active／onHold／completed／dropped）、`kind`（sequential／parallel／singleActions）、`deferAt`、`dueAt`、`completedAt`、`flagged`、`reviewIntervalDays` |
| folder | `name`、`parentId` |
| tag | `name`、`parentId`、`status`（active／onHold／dropped） |

日期一律是浮動時間字串 `YYYY-MM-DDTHH:mm`（不帶時區，規格第 2 項）；`completedAt` 也一樣。

## 4. 合併規則

套用順序：照伺服器 `seq` 由小到大。所有裝置拿到同一份日誌就算出同一個狀態。

每個欄位記 `{ value, hlc, txId }`。交易 T 要寫欄位 f，目前的值是交易 E 寫的：

1. **E 是 T 的祖先**（沿 `parents` 往回找得到 E）：T 是後一筆，直接採用，不算衝突。
2. **否則是並發**：HLC 大的贏（相同時比 txId）。不管誰贏都記一筆衝突：`{ entity, id, field, winner: {value, txId, hlc}, loser: {value, txId, hlc} }`。
3. 祖先判斷：從 T 的 parents 往回走，碰到 `seq < E.seq` 就不用再往下（祖先的 seq 一定比較小）。加記憶化，避免每次都從頭走。

標籤：每個 (task, tag) 配對記最後一次加入和移除的交易。加入和移除彼此並發時，**加入贏**並記衝突；有因果關係時照因果。

刪除：`deleted` 也當成一個欄位，`delete` 寫 true、`restore` 寫 false，照上面同一套規則。被刪的項目留在狀態裡（`deleted: true`），查詢時預設隱藏。

`set` 碰到不存在的 id（create 還沒到或格式錯）：跳過並記衝突，原因寫「找不到項目」。

### 衝突處理（2026-11-12 起）

不新增資料格式：處理衝突就是一筆普通修改。某個欄位（或標籤配對）被一筆**同時看過衝突雙方**的交易寫入時（雙方的 txId 都是它的祖先），replay 就把那筆衝突拿掉（`src/core/state.ts` 的 `settle`）。只看過一邊的寫入不算，衝突留著。

- 「保留目前的值」：把目前採用的值再寫一次；「改用另一個」：寫輸掉那邊的值；標籤寫 tagAdd／tagRemove，`deleted` 寫 delete／restore（`conflictOps`，`src/core/settings.ts`）。
- 「全部保留目前的值」：所有衝突的保留寫成同一筆交易，一次復原。
- 項目已刪除：只給「知道了」（＝保留）。項目不存在或格式不支援：沒有按鈕，寫不進去（`conflictAction` 回 null）。
- 使用者手動改了那個欄位，衝突也一併消失：他已經看過兩邊再改。
- 網頁：設定 › 衝突（`conflictsBody`，`src/web/main.ts`）；iPhone：設定 › 衝突（`SettingsView.conflicts`）。驗收：`test/conflict-resolve.test.ts`、`web-ui-e2e` 的衝突段、`SettingsUITests`。

## 5. 介面

```ts
// src/core/
replay(log: StoredTransaction[]): State                    // 從頭組回
apply(state: State, tx: StoredTransaction): State          // 增量套用（DO 用）
frontier(state): string[]                                  // 目前沒有後繼的交易 ID，當新交易的 parents
query(state, filter): TaskView[]                           // MCP 查詢用
```

`State` 要能 `JSON.stringify` 出穩定的結果（key 排序固定），測試用它比對兩邊是否一致。

## 6. 伺服器端（DO）

- `UserLog` 記憶體裡快取 `State`。第一次用到時 `replay` 整份日誌，之後每次 append 成功就 `apply`。
- 新增 DO 內部方法 `writeOps(ops, tokenId, requestId, txId)`：在同一個 `transactionSync` 裡取目前 frontier 當 parents、用伺服器時間算 HLC、寫入，避免讀 frontier 和寫入之間被插隊。
- 驗證 payload：`POST /v1/tx` 收到的 payload 要先過核心的格式檢查，壞掉整批 400（現在伺服器完全不看 payload）。

## 7. MCP

- 端點：`/mcp`，用 Agents SDK 的 `createMcpHandler`（`agents/mcp/server`，Streamable HTTP，無狀態）。舊的 `McpAgent` 已停用，不要用。
- 驗證：`Authorization: Bearer <token>`，只接受 `kind = ai` 的 token，自己驗完再用 `handler.fetch(request, { authInfo })` 傳進去。
- 工具（第一批）：

| 工具 | 說明 |
|---|---|
| `list_tasks` | 篩選：inbox、projectId、tagId、dueBefore、flagged、包含已完成、包含已刪除、關鍵字。回傳精簡欄位 |
| `get_task` | 單一任務完整欄位、標籤、最後修改者 |
| `create_task` | 可一次帶標籤、位置 |
| `update_task` | 只送改到的欄位 |
| `complete_task` | 寫 `completedAt`（呼叫端給的浮動時間，沒給就用伺服器的台北時間） |
| `delete_task`／`restore_task` | |
| `list_projects`、`create_project` | |
| `list_tags`、`list_folders` | |
| `list_conflicts` | 唯讀 |

- 每個寫入工具接受選填的 `idempotencyKey`。有給就用 `sha256(tokenId + idempotencyKey)` 當交易 ID，重試不會寫兩次（規格第 6 項）；沒給就隨機。
- 每次工具呼叫是一筆交易，`requestId` 用 MCP 的 session ID＋JSON-RPC id，之後做「撤銷整批」用。
- 「最後修改者」：交易的 `deviceId` 對應到 token 名稱（例如「Claude Code」「Grok」）。

## 8. 測試（必要）

- 決定性：同一份日誌 `replay` 兩次、以及「`replay` 前半＋`apply` 後半」，`JSON.stringify` 完全一樣。
- 兩台離線分岔：A、B 各接在同一筆後面改同一欄位 → 並發，HLC 大的贏，有一筆衝突；C 看過 A 才改 → 不算衝突。
- 時鐘快的裝置並發時贏，但有衝突紀錄。
- 位置是一個欄位：一邊移到專案、一邊移到任務底下，結果只會是其中一個完整的位置。
- 標籤：並發加不同標籤都保留；同一標籤並發加和移除 → 加入贏。
- 刪除與復原。
- 不認得的 op 跳過並記衝突，不會丟例外。
- 核心原始碼禁用字掃描。
- MCP：用 MCP SDK 的 client 打本機 `wrangler dev` 的 `/mcp`，走一次建任務→查→改→完成→刪除→復原；device token 打 `/mcp` 回 401。
