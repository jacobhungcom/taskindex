# 為什麼後端選 Cloudflare

TaskIndex 的使用情境是**一個人自己架、自己用**：一個帳號、幾台裝置（iPhone、Mac、網頁）加上自己的 AI（MCP）。下面的比較都以這個情境為準，沒有考慮多使用者 SaaS。

最後比的是 Cloudflare 和 Supabase 兩家的免費方案。

## 個人自架最在意的兩件事

1. **資料不能掉**：GTD 裡放的是好幾年的承諾和專案，要有備份，而且要能還原。
2. **服務不能停**：AI 每天都要讀寫，人出國一個月回來也要能直接用。

這兩點 Cloudflare 免費方案都有，Supabase 免費方案都沒有。

## 免費方案對照

| 面向 | Cloudflare 免費 | Supabase 免費 |
|---|---|---|
| 月費 | 0 美元 | 0 美元 |
| 備份 | 每天的 cron 把交易日誌備份到 R2（見 `docs/backup.md`）；SQLite Durable Object 另外內建時間點還原（PITR） | 沒有自動備份，要升級 Pro（每月 25 美元）才有每日備份 |
| 閒置會不會被停 | 不會 | 閒置 7 天後專案會被暫停，要手動恢復；暫停期間 App 和 AI 都連不上 |
| 資料容量 | Durable Object 每個 1 GB、全帳號 5 GB | 資料庫 500 MB |
| 附件容量 | R2 免費 10 GB，下載不收流量費 | Storage 1 GB，流量有額度限制 |
| 個人用量夠不夠 | 交易日誌是文字，1 GB 夠用很多年 | 資料庫夠用，附件容量比較快碰到上限 |

## 架構適配度

TaskIndex 的同步設計是「只追加的交易日誌，加上伺服器統一編流水號」（見 `docs/sync-core-v0.md`）。兩家實作同一套設計的方式如下：

| 需求 | Cloudflare | Supabase |
|---|---|---|
| 交易依序寫入、編 `seq` | Durable Object 一個使用者一個，所有寫入都經過它，天生不會互搶 | Postgres 交易內加鎖，再配 `bigserial` |
| 只能追加、不能改刪 | 程式本來就沒有 update／delete 端點 | 要靠 RLS 不開 update／delete 權限，必要時加 trigger |
| AI 查詢（MCP） | Durable Object 把組好的狀態快取在記憶體，查詢在裡面做完 | Edge Function 每次呼叫都沒有狀態，得重新組狀態或另存快照 |
| 即時通知 | Durable Object 直接管 WebSocket | Realtime 訂閱 insert |
| 附件 | R2 | Storage |
| 排程（備份、到期通知） | Cron Triggers | pg_cron 或排程觸發 Edge Function |
| 網頁前端 | Workers Static Assets，跟後端放同一個 Worker | Supabase 不託管前端，要另外找地方放 |

## 資安

| 面向 | Cloudflare | Supabase |
|---|---|---|
| 對外入口 | 只有 Worker 自己定義的路由，資料庫沒有對外入口 | 預設開放 REST API 加一把公開的 anon key，資料安全全靠 RLS 寫對；RLS 漏開就等於資料外洩 |
| 登入驗證 | 自己實作：密碼、TOTP、Passkey、救援碼、登入鎖定、安全事件通知（見 `docs/security.md`） | 有現成的 Auth，功能完整，但個人自用的需求不大 |
| 最高權限的鑰匙 | `ADMIN_TOKEN` 加上 Cloudflare 帳號 | `service_role` key（能繞過所有 RLS）加上資料庫密碼 |

不管選哪家都一樣要做：**雲端帳號本身開 2FA**。帳號被盜，上面所有防護都沒用。

## Cloudflare 的代價

- 登入驗證要自己寫，寫錯了沒有 RLS 這種第二道防線。
- Durable Objects 有學習成本。
- 沒有像 Supabase 那樣現成的資料表瀏覽介面。
- Workers 的 `fetch` 不支援 HTTP/2，APNs 推播要另外處理（Supabase 的 Deno 可以直接打 HTTP/2）。
- 自動備份存在 R2，跟主資料在同一個 Cloudflare 帳號；帳號出事會一起受影響。要更保險，可以定期匯出到別的地方。

## 什麼情況改選 Supabase 比較合理

- 要做成多使用者服務：現成的 Auth 和 RLS 可以省下大量工作。
- 想直接用 SQL 查資料，或想要現成的資料表介面。
- 願意付 Pro 方案（每月 25 美元），閒置暫停和備份的問題就都解決了。

可攜性：同步核心（`src/core/`）和傳輸介面（`src/protocol.ts`）都不依賴 Cloudflare 專屬 API，要換後端時只需要重寫傳輸層。

## 待確認

- Cloudflare 免費方案的 PITR 保留天數（付費方案是 30 天）。
- 兩家的方案與額度都會變動，以官方定價頁為準：
  - [Cloudflare Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
  - [Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits)
  - [Supabase pricing](https://supabase.com/pricing)

_整理日期：2026-11-05_
