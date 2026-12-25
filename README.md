# TaskIndex

繁體中文 | [English](README.en.md)

**架在你自己的 Cloudflare 帳號上的 GTD 任務管理工具，AI 也能讀寫你的任務。**<br>
由 Jacob Hung 製作 · [官網](https://jacobhung.com/taskindex/) · [更新紀錄](CHANGELOG.md)

<p>
  <img src="docs/images/web-zh-TW.webp" width="640" alt="電腦上的網頁版：專案「搬家」的任務清單和任務詳情">
  <img src="docs/images/phone-zh-TW.webp" width="188" alt="手機上的同一個專案">
</p>

除了網頁版，TaskIndex 還有遠端 MCP 伺服器，讓 Claude 這類 AI 也能幫你整理任務。

- **排時程：** 設好任務的先後順序，時間軸會標出哪些任務不能拖（要徑）。
- **AI 改錯了，可以整批撤銷：** AI 改過的任務都有標記，同一批修改可以一次復原。
- **定期回顧：** 每個專案各自設定多久看一次，時間到了就會出現在「回顧」。

整個系統是一個 Cloudflare Worker：交易日誌存在 SQLite Durable Object，附件存在 R2，同步核心用 TypeScript 寫成、可以移植，MCP 伺服器是無狀態的。內建每日 R2 備份，也可以選擇加密備份到 GitHub（見 [docs/backup.md](docs/backup.md)）。

網頁版免費。iPhone App 是另一個產品，可能有部分功能需要付費（見下面的「iOS App」）。

**開發方式：** 我決定功能、設計和驗收，程式大部分由 AI（Claude Code、Codex）撰寫。每次更新前都會跑自動測試。

**需要幫忙時：** 程式有問題請開 [issue](https://github.com/jacobhungcom/taskindex/issues)。我不提供代管，也沒辦法個別協助架站；架設時遇到問題，請先看[疑難排解](#疑難排解)。

中文版與[英文版](README.en.md)內容不一致時，以中文版為準。

## 給 AI agent

如果有人請你（AI agent）幫他部署 TaskIndex，照下面「部署到自己的 Cloudflare 帳號」的步驟做，並遵守這幾條：

1. **第 7 步之前停下來，交給使用者。** 誰完成首次設定，誰就是這個站的擁有者，所以帳號和密碼要由使用者決定。不要替使用者決定，也不要自己呼叫首次設定的端點。把網址交給使用者，請對方自己填；可以問想用什麼帳號，但絕對不要在對話裡問密碼。
2. **秘密不進對話。** 請使用者把第 6 步的管理 token 和設定碼存進密碼管理器，不要寫進對話、筆記或紀錄。
3. **有兩步要使用者在 Cloudflare 後台做。** 開啟 R2（第 4 步）會要求綁定付款方式；選 `workers.dev` 子網域（第 5 步）可能需要使用者親自回答。做到這兩步之前，先告訴使用者。
4. **沒有瀏覽器的機器改用 API token**，不要用 `wrangler login`（見第 2 步）。

## 你的資料

TaskIndex 網頁版由你自己架設和維護。放資料進去之前，請注意以下事項：

- **不要存機密。** 密碼、API 金鑰、身分證號、病歷或財務紀錄不該放在任務清單裡。
- **AI 看得到你分享給它的內容。** 把 AI 連上 `/mcp` 後，它讀到的任務會傳給那家 AI 服務，並依該服務的條款處理。
- **資料沒有端對端加密。** 任務和附件存在你的 Cloudflare Durable Object 與 R2 bucket，受你的帳號和 token 保護。不過 Worker 裡執行的程式讀得到這些資料，技術上 Cloudflare 也讀得到。
- **部分功能固定使用台北時間。** 網頁上的「今天」和逾期照你瀏覽器的時區算，但伺服器負責的部分一律用 `Asia/Taipei`：AI 的每日報告、AI 完成任務的時間、到期通知和勿擾時間、訂閱的行事曆，以及任務的建立時間。目前還不能更改。如果你在其他時區，這些時間會有時差。
- **維護要靠你自己。** 管理 token 要自己保管，更新要自己裝，備份也要自己顧（見 [SECURITY.md](SECURITY.md) 與 [docs/backup.md](docs/backup.md)）。本開源專案不提供任何擔保（[授權條款](LICENSE)第 7、8 條）。

## 部署到自己的 Cloudflare 帳號

需要 Node.js 22 以上（用 `node -v` 檢查；`nvm use` 會讀 `.nvmrc`）、git，以及免費的 Cloudflare 帳號。所有東西都在你自己的帳號裡執行，新部署的資料庫是空的，別人看不到你的資料。整個過程大約 15 分鐘。

以下指令都在 clone 下來的資料夾（有 `wrangler.jsonc` 的那層）執行。這樣 `npx wrangler` 才會用本專案安裝的 Wrangler 版本，也才讀得到設定。

在 Windows 請用 PowerShell。看到 `export NAME=值` 時改打 `$env:NAME="值"`，看到 `curl` 時改打 `curl.exe`。

1. 取得程式碼。`npm ci` 跑完沒有錯誤就可以繼續。

   ```sh
   git clone https://github.com/jacobhungcom/taskindex.git
   cd taskindex
   npm ci
   ```

2. 登入 Cloudflare。`login` 會打開瀏覽器請你授權；`whoami` 會顯示要部署到哪個帳號。

   ```sh
   npx wrangler login
   npx wrangler whoami
   ```

   - **這台機器沒有瀏覽器**（遠端伺服器、CI、AI agent 的電腦）：`wrangler login` 會一直等同一台機器上的瀏覽器，最後逾時。改用 API token：在後台 My Profile › API Tokens › Create Token，從「Edit Cloudflare Workers」範本開始，確認包含 Workers R2 Storage: Edit，然後在執行下面的指令前先 `export CLOUDFLARE_API_TOKEN=<token>`。
   - **有多個帳號：** `whoami` 列出不只一個時，用 `export CLOUDFLARE_ACCOUNT_ID=<Account ID>` 指定要部署的帳號。

3. 選用：在 `wrangler.jsonc` 改成自己想要的名稱。`name` 是 Worker 名稱，會成為網址的一部分（`https://NAME.YOUR-SUBDOMAIN.workers.dev`）；`r2_buckets` 底下的 `bucket_name` 是附件存放處。帳號裡沒有同名的 Worker 或 bucket 的話，用預設值就可以。要改請現在改：有資料之後才換名稱，會變成一個全新的空 Worker 或 bucket。

4. 開啟 R2，再建立附件 bucket。

   - **先開啟 R2**（這個帳號沒用過 R2 的話）：在 [Cloudflare 後台](https://dash.cloudflare.com/) 打開 R2 Object Storage，照步驟開啟。沒開之前，下面的指令會失敗，訊息是「Please enable R2 through the Cloudflare Dashboard」（code 10042）。
   - **費用提醒：** R2 是付費服務，每月有免費額度；就算用量從沒超過，開啟時也會要求綁定付款方式。個人的任務清單加附件通常遠低於免費額度（作者自己用到現在都沒超過），但還是建議看一下下面的「控制費用」，並設定預算警示。
   - **用你的 bucket 名稱：** 第 3 步改過 `bucket_name` 的話，把指令裡的 `gtd-attachments` 換成你的名稱。
   - **Wrangler 問要不要幫你加設定時選「否」**（「Would you like Wrangler to add it on your behalf?」）。`wrangler.jsonc` 已經用 `ATTACHMENTS` 設定好了；選「是」會多出一個程式用不到的綁定。

   ```sh
   npx wrangler r2 bucket create gtd-attachments
   ```

5. 部署。如果帳號還沒有 `workers.dev` 子網域，Wrangler 會請你選一個；這一步請在互動式終端機執行；在腳本或 AI agent 的環境裡，這個問題會自動回答「否」，部署就會停住。也可以先到後台（Workers & Pages）選好子網域。部署完會印出你的網址 `https://NAME.YOUR-SUBDOMAIN.workers.dev`，請記下來。打開後會進到 `/app/`。

   ```sh
   npx wrangler deploy
   ```

   做完第 6 步之前，網站會拒絕首次設定，所以不會有人搶先佔用你的站。

6. 設定三個 secret。每次執行 `secret put` 都會請你輸入值，貼上時畫面不會顯示，貼好直接按 Enter。secret 會立刻生效，不用重新部署。

   ```sh
   # 印出隨機的管理 token：先存進密碼管理器
   node -p "require('crypto').randomBytes(32).toString('hex')"
   npx wrangler secret put ADMIN_TOKEN      # 貼上那個 token

   # 印出隨機的設定碼：也存起來
   node -p "require('crypto').randomBytes(16).toString('hex')"
   npx wrangler secret put SETUP_CODE       # 貼上設定碼；只在第 7 步用一次

   npx wrangler secret put PUBLIC_APP_URL   # 第 5 步的網址，例如 https://NAME.YOUR-SUBDOMAIN.workers.dev（不含 /app/）
   ```

   管理 token 要留著，連接 AI 和忘記密碼時救回帳號都會用到。貼上時不要多帶空白。設定碼請用夠長的隨機值，不要用好記的短碼，因為在你完成第 7 步之前，知道網址又猜中設定碼的人可以搶先建立帳號。新安裝不要設定 `WEB_PASSWORD`，它會關閉首次設定。

7. 打開 `https://NAME.YOUR-SUBDOMAIN.workers.dev/app/`（結尾要有斜線）。網頁介面預設是英文，標題是「First-time setup」（首次設定），有四個欄位：Username（帳號，3 到 32 字元：英文字母、數字、`.`、`_`、`-`）、Password（密碼，至少 12 字元）、Setup code（設定碼）、Confirm new password（再輸入一次密碼）。第 6 步做完就接著做這一步。成功的話會看到空的任務清單；沒成功就到下面的「疑難排解」找對應的訊息。

   帳號和密碼請自己決定，完成這一步後，你就是這個站的擁有者。如果是 AI agent 幫你部署，它應該在這裡停下來，讓你自己填。之後要改帳號或密碼，請到設定 › 帳號與安全。

8. 選用：在設定裡開啟驗證碼或 passkey；把 AI 連上 `/mcp`（見下面的「遠端 MCP」）。passkey 會綁定建立時的網址，之後改用自訂網域的話，把 `PUBLIC_APP_URL` 設成新網域，並在新網域重新建立 passkey。

檢查 Worker 有沒有在跑：`curl https://NAME.YOUR-SUBDOMAIN.workers.dev/health` 會回 `{"ok":true}`。這只代表 Worker 有回應，不會檢查 secret 設得對不對。

### 更新到新版

你的網站不會自動更新。想在有新版時收到通知，到本 repo 的 GitHub 頁面按 **Watch › Custom › Releases**。

1. 先看 [CHANGELOG.md](CHANGELOG.md)，確認新版有沒有額外步驟。
2. 在當初 clone 的資料夾執行：

   ```sh
   git pull
   npm ci
   npx wrangler deploy
   ```

3. 打開 `/app/`，用強制重新整理（Shift 加重新整理鍵）載入新版。

任務、附件和 secret 都存在你的 Cloudflare 帳號裡，不在程式碼裡，更新後都會保留。

**改過 `wrangler.jsonc`，`git pull` 說本機的修改會被覆蓋（「Your local changes … would be overwritten by merge」）：** 先把你的修改收起來，更新完再放回去。

```sh
git stash
git pull
git stash pop
```

部署前打開 `wrangler.jsonc`，確認 `name` 和 `bucket_name` 還是你自己的名稱。名稱不對的話，會部署成另一個空的網站，或連到別的附件 bucket。如果 `git stash pop` 顯示衝突（CONFLICT），檔案裡會同時出現兩種寫法：名稱留你的，其他設定用新版的，再刪掉 `<<<<<<<`、`=======`、`>>>>>>>` 這幾行。

## 控制費用

- **一個人用，Workers 免費方案就夠。** 免費方案超過每日額度時，請求會失敗到 UTC 00:00 為止，不會產生費用。
- **Workers 付費方案超過內含額度會計費。** 在 Cloudflare 後台設定支出上限（Billing › Spend Management）和預算警示（Billing › Billable Usage › Create budget alert）。支出上限不包含 R2，預算警示則包含。封鎖需要一點時間，實際費用可能會超過上限。
- **程式本身已經做的事：** 登入類端點每個 IP 每分鐘約 30 次（Cloudflare 依機房分開計算，瞬間爆量可能多過幾次）；token 只能用在 `me` 和用 `POST /admin/tokens` 建立過的使用者，亂編的 token 不能建立新的儲存空間；附件需要 token 且有大小上限；靜態檔案免費；預覽網址已關閉。
- **R2 需要綁定付款方式。** 每月有免費額度，個人任務清單通常用不到上限。上面的預算警示包含 R2，即使用免費方案也建議設定。
- **查看用量：** Workers & Pages › 你的 Worker › Metrics，以及 R2 › 你的 bucket › Metrics。

## 疑難排解

網頁介面預設是英文，可以在設定裡切換成繁體中文。下表列出兩種語言的訊息。

| 看到什麼 | 原因 | 怎麼做 |
| --- | --- | --- |
| `r2 bucket create` 失敗並提到要開啟 R2（code 10042） | 這個帳號還沒開啟 R2 | 在 Cloudflare 後台開啟 R2（R2 Object Storage，會要求綁定付款方式），再做一次第 4 步 |
| `wrangler login` 逾時 | 這台機器沒有瀏覽器 | 改用 API token（第 2 步） |
| `wrangler deploy` 停在 `workers.dev` 子網域的問題 | 不是互動式終端機 | 自己在終端機執行，或先到後台（Workers & Pages）選好子網域 |
| 想換帳號名稱或密碼 | | 設定 › 帳號與安全 |
| `wrangler deploy` 失敗並提到 R2 bucket 名稱 | 這個帳號沒有該 bucket，或名稱和 `bucket_name` 不同 | 用 `npx wrangler whoami` 確認帳號，再用 `wrangler.jsonc` 裡的名稱做第 4 步 |
| `wrangler deploy` 失敗並提到 migrations 或 Durable Objects | `wrangler.jsonc` 的 `migrations` 被改過 | 不要改 `migrations`；改回這個 repo 裡的內容再部署 |
| `wrangler deploy` 在打包時停住（`build:web`、esbuild） | Node.js 版本低於 22，或沒有跑 `npm ci` | 安裝 Node.js 22，跑 `npm ci`，再部署 |
| `wrangler` 說你沒登入、用錯帳號，或找不到 `wrangler.jsonc` | 登入過期、有多個帳號，或你在別的資料夾 | 回到 clone 下來的資料夾；`npx wrangler login`，再 `npx wrangler whoami` |
| 網址顯示「Not found」或空白頁 | 瀏覽器用了舊的副本，或 App 沒載入 | 打開結尾有斜線的 `https://NAME.YOUR-SUBDOMAIN.workers.dev/app/` 並強制重新整理。`npx wrangler tail` 看不到這類頁面載入 |
| 「Setup is unavailable. Ask the owner to configure a setup code.」／「目前無法建立帳號，請部署者先設定設定碼。」 | 沒有設定 `SETUP_CODE`（部署者就是你） | `npx wrangler secret put SETUP_CODE`，再送出一次表單 |
| 首次設定頁出現「Login details are incorrect.」／「登入資料不正確。」 | 設定碼不對 | 重新貼上存好的設定碼。弄丟了就用 `npx wrangler secret put SETUP_CODE` 設新的 |
| 首次設定頁出現「Unable to complete the request. Please try again.」／「無法完成，請稍後再試。」 | 兩次密碼不同，或帳號不符合第 7 步的規則 | 修正欄位再送出 |
| 「Too many attempts. Try again in 15 minutes, or use a passkey.」／「嘗試次數過多，請於 15 分鐘後再試，或使用 passkey。」 | 同一個 IP 在 5 分鐘內輸錯 5 次密碼或設定碼，或所有來源在 15 分鐘內合計錯 50 次 | 等 15 分鐘。設新的 `SETUP_CODE` 不會解除鎖定 |
| 「Too many requests from this network. Wait a minute and try again.」／「這個網路的請求太多，請等一分鐘再試。」 | 同一個 IP 一分鐘內超過 30 次登入類請求 | 等一分鐘。如果一直發生，代表那個網路上有人（或攻擊者）在大量送出請求，可以到 設定 › 裝置與連線 › 安全紀錄 查看 |
| 新安裝卻顯示「Log in to view your actions」（登入以查看你的任務）或「First-time setup is closed. Please log in.」／「首次設定已關閉，請登入。」 | 已經設定過，或被 `WEB_PASSWORD` secret、用 `POST /admin/tokens` 建立的 token 關閉 | 用你建立的帳號登入。沒有資料的安裝可以用 `npx wrangler secret delete WEB_PASSWORD` 移除 `WEB_PASSWORD` |
| 忘記密碼（和第二道驗證） | | 用下面的指令取得重設碼，再照指令下方的步驟做 |
| 弄丟管理 token | | 用 `node -p "require('crypto').randomBytes(32).toString('hex')"` 產生新的，再 `npx wrangler secret put ADMIN_TOKEN`；舊的立即失效，已登入的裝置不受影響 |
| 到期通知沒有連結 | `PUBLIC_APP_URL` 沒設或不是 `https://` | `npx wrangler secret put PUBLIC_APP_URL` |
| 其他狀況 | | 重現問題時用 `npx wrangler tail` 看即時日誌，並檢查 `/health` |

忘記密碼時取得重設碼：

```sh
curl -X POST https://NAME.YOUR-SUBDOMAIN.workers.dev/admin/recovery -H "Authorization: Bearer YOUR-ADMIN-TOKEN"
```

回應是 `{"resetCode":"...","expiresInSeconds":900}`；回 `{"error":"Unauthorized"}` 代表管理 token 不對。接著：

1. 在登入頁選「Use reset code」（使用重設碼），貼上 `resetCode` 的值，按「Log In」（登入）。重設碼只能用一次、15 分鐘內有效；再申請一個新的，舊的就失效。
2. 設定頁會打開並顯示「Set a new password to finish account recovery.」（請設定新密碼以完成帳號救援。），在那裡設定新密碼。

更多問答見 [FAQ](FAQ.md)（英文）。

## 使用網頁版

網頁有收件匣、日曆、已標旗、專案、標籤、已完成與已放棄、已刪除及衝突等檢視。任務可以編輯名稱、日期、旗標、位置、標籤、備註，以及四種狀態（進行中、暫停、完成、放棄）。專案、資料夾和標籤在側欄建立與編輯。搜尋涵蓋任務名稱、備註和已刪除的項目。完成或刪除後，通知裡有「復原」。其他裝置的修改會即時出現；離線時的修改會在恢復連線後依序補送。

收件匣與專案頁用樹狀顯示子任務，可以展開或收合。把任務拖到另一列的上緣或下緣可以改順序，拖到中間會變成那一列的子任務，也可以拖到側欄的專案或標籤。專案、資料夾、標籤可以在側欄拖拉排序或移進上一層。按住 `⌘`／`Ctrl` 點擊可以多選，按住 `Shift` 可以連選；拖其中一列會一起移動。拖拉後的通知有「復原」。手機上可以在任務詳細資料用「移到…」，專案資訊裡有「移到資料夾…」。

鍵盤快捷鍵：

| 按鍵 | 操作 |
| --- | --- |
| `⌘K`／`Ctrl+K` | 指令面板，可以跳到檢視、專案、標籤或任務 |
| `⌘K`／`Ctrl+K` →「移到…」 | 把選取的任務移到專案或收件匣 |
| `N` | 快速新增任務 |
| `/` | 搜尋任務 |
| `↑`／`↓` | 在清單中移動選取 |
| `Enter` | 在選取的任務下方新增同層任務 |
| `⇧I`（`Shift+I`） | 顯示或隱藏任務詳細資料 |
| `⌥↑`／`⌥↓`（Windows 用 `Alt`） | 把任務在同一層內上移或下移一格 |
| `⌥→`／`⌥←`（Windows 用 `Alt`） | 把任務縮排成上一個任務的子任務，或升回上一層 |
| `Space`、`F`、`Backspace` | 完成或取消完成、切換旗標、刪除選取的任務 |
| `Esc`、`?` | 關閉詳細資料或浮層、顯示快捷鍵說明 |

文字欄位有焦點時，單鍵快捷鍵不會觸發；`Esc` 和 `⌘K`／`Ctrl+K` 仍然有效。目前的檢視和選取的任務會寫進網址 hash，重新整理或按上一頁會回到同一個畫面。登出會作廢這個瀏覽器的 token；如果還有修改沒同步，App 會先問你。

## 本機開發（想改程式的人再看）

只是要架來用的話，可以跳過這一節。想把修改送回這個專案，請先讀 [CONTRIBUTING.md](CONTRIBUTING.md)（英文）。

需要 Node.js 22 和 npm。在 repo 根目錄執行：

```sh
npm ci
npm run setup
npm run dev
```

打開 `http://127.0.0.1:8787/app/`，輸入 setup 印出的本機設定碼，自選帳號和密碼（至少 12 字元）。setup 會建立 `.dev.vars`，內含隨機的 `ADMIN_TOKEN` 和 `SETUP_CODE`，不含 `WEB_PASSWORD`。它不會覆寫既有的檔案、不會印出管理 token，建立的檔案只有擁有者能讀。這個檔案要保密，Git 已經忽略它。既有的安裝請保留原本的 `.dev.vars`，沿用原本的登入。

Worker 設定：

| Binding | 用途 |
| --- | --- |
| `PUBLIC_APP_URL`（secret） | 你網站的網址，不含 `/app/`。要 HTTPS，或 localhost／127.0.0.1 的 HTTP。沒設或格式不對時，通知不附連結，地理編碼改用通用的 User-Agent。 |
| `DEFAULT_USERNAME`（選用 secret） | 舊版 `WEB_PASSWORD` 登入用的帳號，預設 `admin`。已建立的帳號優先。 |
| `SETUP_CODE`（secret） | 建立第一個帳號時必填的設定碼，有設定的話，localhost 也要輸入設定碼。自己的部署用 `wrangler secret put SETUP_CODE` 設定。沒設時遠端拒絕首次設定；localhost／127.0.0.1 可以不用設定碼。已建立的帳號登入不需要它。 |
| `ADMIN_TOKEN`（secret） | 管理用憑證；本機由 setup 產生。絕對不要公開。 |
| `WEB_PASSWORD`（選用的舊版 secret） | 只給既有安裝用。新安裝用首次設定；設了這個值會關閉首次設定。 |

本機這些值放在 `.dev.vars`；正式環境照上面部署步驟用 `npx wrangler secret put` 設定。本機 setup 腳本不會建立 Cloudflare 資源、不會部署、也不會改 Wrangler 設定。`npm run dev` 時 Wrangler 用本機模擬的 Durable Object 和 R2。

## 測試

- 全部測試：`npm test`
- 單一測試檔：`npx vitest run test/api.test.ts`
- 單一測試：`npx vitest run test/api.test.ts -t 'requires a live token'`
- 型別檢查：`npx tsc --noEmit`
- 本機 MCP 端對端 smoke：`ADMIN_TOKEN=... node scripts/mcp-smoke.mjs`（需要本機 Wrangler）
- 全部 smoke 與瀏覽器端對端測試：`./scripts/e2e-all.sh`（需要 Playwright Chromium、`age`／`age-keygen`，以及 `.dev.vars` 裡的一行 `WEB_PASSWORD`，填任何本機測試密碼；開始前會列出缺少的東西）

測試使用 Cloudflare 的 Vitest 外掛和本機 binding。另開一個終端機，在 `wrangler dev` 執行中時，用和 `.dev.vars` 相同的管理 secret 跑 curl smoke 測試：

```sh
ADMIN_TOKEN='replace-with-a-long-random-secret' ./scripts/smoke.sh
```

本機 Worker 用別的位址時設定 `BASE_URL`。每一步會印 PASS 或 FAIL，失敗時以非零狀態結束。

`e2e-all.sh` 會替 smoke、MCP smoke 和每支瀏覽器測試各建一個全新的 Wrangler `--persist-to` 資料夾並啟動本機伺服器；每支瀏覽器測試在同一個資料庫跑兩次。分開跑可以避免舊的測試資料堆在側欄、測試名稱互撞。截圖和 Wrangler 日誌存在系統暫存資料夾。會寫入測試資料的腳本只接受 localhost 的 `BASE_URL`。絕對不要對真正的部署執行。

## API 說明

用 `POST /admin/tokens` 建立裝置或 AI token，帶 `Authorization: Bearer <ADMIN_TOKEN>`，body 是 `{"kind":"device","name":"my-device"}`。選用的 `userId` 預設 `me`；其他 `userId` 會在建立第一個 token 時登記，沒登記的名稱會被拒絕。回傳的 token 要存好，明文只會在建立時回傳一次。用 `POST /admin/tokens/<id>/revoke` 作廢。`/v1/tx` 和附件要在 Bearer header 放裝置 token；AI token 只能用在 `/mcp`。交易裡的 `deviceId` 取自 token ID，不信任 request body。附件名稱是上傳內容的小寫 SHA-256 十六進位雜湊。

瀏覽器的 WebSocket 不能設定 Authorization header，所以先用 Bearer token 呼叫 `POST /v1/ws-ticket`。它回傳 `{ticket, expiresAt}`：60 秒內有效、只能用一次的票證。再連到 `/v1/ws?ticket=<ticket>`。網址裡永遠不接受長期 token。token 作廢後，還沒用的票證也會失效。有新交易寫入時，WebSocket 會送出 `{"type":"head","head":<seq>,"lastTxId":"..."}`。

## 遠端 MCP

每個 AI 各建一把 AI token，之後可以單獨作廢：

1. 在網頁版打開設定 › 裝置與連線，找到「AI 連線」。
2. 輸入名稱（例如 `Claude Code`），選擇範圍，按「新增 AI token」。只想讓 AI 看、不想讓它改，就選唯讀。
3. 複製 token 存好，它只會顯示一次。MCP 網址就在下面，也可以直接複製。

在 Claude Code 執行這行，換成你的網址和 token：

```sh
claude mcp add --transport http taskindex https://NAME.YOUR-SUBDOMAIN.workers.dev/mcp --header "Authorization: Bearer YOUR-AI-TOKEN"
```

其他 AI 用同樣的網址和 header 就能連，`/mcp` 走 Streamable HTTP。裝置 token 不能用在 `/mcp`。

也可以用管理 token 從指令建立，方便寫成腳本：

```sh
curl -X POST https://NAME.YOUR-SUBDOMAIN.workers.dev/admin/tokens \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"kind":"ai","name":"Claude Code","userId":"me"}'
```

工具涵蓋任務的查詢、新增、修改、移動、完成、刪除與復原；專案、資料夾、標籤的查詢、新增與修改；以及唯讀的衝突列表。`move_task` 接受目標位置，以及選用的 `before` 或 `after` 同層任務 ID。寫入工具接受選用的 `idempotencyKey`；重試時用同一個 key 和同樣的參數。也接受 `batchId`：同一次 AI 對話請求裡的寫入傳同一個值，之後就能整批撤銷。沒帶 `batchId` 時，每次寫入各自一個請求 ID。任務日期欄位用不帶時區的本地時間 `YYYY-MM-DDTHH:mm`。

## iOS App

iPhone App（[App Store](https://apps.apple.com/app/id6831027944)）是另一個產品，程式碼不在這個 repo 裡，可能有部分功能需要付費。App 用你自己的 iCloud 同步，所以 iPhone 上的任務不會出現在網頁版，也不會傳給 AI。之後的版本會支援連到你自架的 TaskIndex。在那之前，可以用 iPhone 的瀏覽器打開你的網頁版。

## 贊助

TaskIndex 網頁版的所有功能都免費，以後也是。如果它對你有幫助，可以到 [Ko-fi](https://ko-fi.com/jacobhung) 贊助，用來支付 Apple 開發者帳號年費、開發用到的訂閱服務和開發所花的時間。贊助不會解鎖任何功能。

## 授權

[Apache License 2.0](LICENSE)。其他專案的圖示與地圖資料列在 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。授權不包含 TaskIndex 名稱與圖示的使用權（第 6 條）：如果你發布自己的版本，請另取名稱。

**使用 TaskIndex 的程式時：** 你可以使用、修改，也可以用在商業用途。散布原版或修改版時，請附上 [LICENSE](LICENSE)、保留 [NOTICE](NOTICE) 裡的作者與來源，並註明你改過哪些檔案（第 4 條）。

如果你只是自己架來用，不需要註明。但如果你願意在網站、文章或專案裡提到它，我會很高興。可以直接複製這一行：

```md
使用 [TaskIndex](https://github.com/jacobhungcom/taskindex) 製作，作者 Jacob Hung
```

GTD® 和 Getting Things Done® 是 David Allen Company 的註冊商標。TaskIndex 是獨立開發的工具，與 David Allen Company 沒有關係，也沒有得到該公司的授權或背書。

回報資安問題請見 [SECURITY.md](SECURITY.md)。
