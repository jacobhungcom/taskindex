# Changelog

What changed for people who run their own TaskIndex, newest first. Each version says whether an update needs more than `git pull`, `npm ci` and `npx wrangler deploy`.

These numbers are for the server and web app in this repo. The iPhone app has its own version numbers.

每一版的變動，最新的在最上面。這裡的版本號是伺服器和網頁的，iPhone App 有自己的版本號。

## 1.1.1 (2026-12-25)

Documentation only; the server and web app work the same as in 1.1.0.

- The README says which features always use Taipei time, whatever your time zone is.
- Easier setup: the clone command has the real address, the random values no longer need `openssl`, and there is a note for Windows.
- Connecting an AI is explained with the button in Settings instead of a command.
- **To update:** nothing extra to do.

只改文件，伺服器和網頁的功能跟 1.1.0 一樣。

- README 寫明哪些功能固定使用台北時間。
- 安裝更簡單：clone 指令直接放真正的網址，產生隨機值不再需要 `openssl`，也加了 Windows 的說明。
- 連接 AI 改成教你在設定頁按按鈕建立，不用打指令。
- **更新時：** 不用額外處理。

## 1.1.0 (2026-12-25)

- The bottom of Settings shows which version you are running, who made TaskIndex, and links to the website and GitHub.
- Fixed: on a phone, the project type and the counts under the title ran together.
- Fixed: in the expanded task editor, a sync no longer takes keyboard focus away from the status and delete buttons.
- The README opens with screenshots, and says how TaskIndex is built and where to get help.
- **To update:** nothing extra to do.

- 設定頁最下面會顯示你用的版本、作者，以及官網和 GitHub 連結。
- 修正：手機版標題下面的專案類型和數量黏在一起。
- 修正：在展開的任務編輯畫面用鍵盤操作時，同步不會再讓狀態和刪除按鈕失去焦點。
- README 開頭加上截圖，並說明開發方式和需要幫忙時怎麼做。
- **更新時：** 不用額外處理。

## 1.0.3 (2026-12-25)

Documentation only; the server and web app work the same as in 1.0.2. The license is still Apache 2.0.

- New [NOTICE](NOTICE) file with the author and source. The README explains what to keep when you distribute TaskIndex or your own version of it, and has a line you can copy to credit it.
- The README says that GTD® is a trademark of the David Allen Company and that TaskIndex is not affiliated with it.
- **To update:** nothing extra to do.

只改文件，伺服器和網頁的功能跟 1.0.2 一樣。授權仍是 Apache 2.0。

- 新增 [NOTICE](NOTICE)，寫明作者與來源。README 說明散布 TaskIndex 或修改版時要保留什麼，也附上一行可以直接複製的署名文字。
- README 註明 GTD® 是 David Allen Company 的商標，TaskIndex 與該公司沒有關係。
- **更新時：** 不用額外處理。

## 1.0.2 (2026-12-25)

Documentation only; the server and web app work the same as in 1.0.1.

- The README has a section on updating: how to hear about new versions, and what to do when `git pull` stops because you edited `wrangler.jsonc`.
- Corrected: the iPhone app syncs through iCloud only for now. Connecting it to your own server comes in a later version, not in 1.1.0.
- **To update:** nothing extra to do.

只改文件，伺服器和網頁的功能跟 1.0.1 一樣。

- README 新增「更新到新版」：怎麼收到新版通知，以及改過 `wrangler.jsonc` 而 `git pull` 停住時怎麼處理。
- 更正：iPhone App 目前只用 iCloud 同步。連到自架伺服器會在之後的版本提供，不是 1.1.0。
- **更新時：** 不用額外處理。

## 1.0.1 (2026-12-25)

README changes only; the server and web app work the same as in 1.0.0.

- The README is now written in Traditional Chinese first and reads more naturally. The English version moved to [README.en.md](README.en.md), and `README.zh-TW.md` is gone.
- It now says plainly what is free: every feature of the web app. The iPhone app is a separate product, and some of its features may be paid.
- **To update:** nothing extra to do.

只改 README，伺服器和網頁的功能跟 1.0.0 一樣。

- README 改成以繁體中文為主，文字重新順過。英文版移到 [README.en.md](README.en.md)，原本的 `README.zh-TW.md` 拿掉了。
- 寫清楚哪些免費：網頁版的所有功能都免費。iPhone App 是另一個產品，可能有部分功能需要付費。
- **更新時：** 不用額外處理。

## 1.0.0 (2026-12-25)

First public release: the TaskIndex server and web app, to run on your own Cloudflare account.

- **To update:** nothing to do for a new installation. Follow the README.

第一個公開版本：可以架在自己 Cloudflare 帳號上的 TaskIndex 伺服器與網頁。

- **更新時：** 新安裝不用額外處理，照 README 做即可。
