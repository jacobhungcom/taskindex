# TaskIndex

[繁體中文](README.md) | English

**A GTD task manager on your own Cloudflare account. AI can read and change your tasks too.**<br>
Made by Jacob Hung · [Website](https://jacobhung.com/taskindex/) · [Changelog](CHANGELOG.md)

<p>
  <img src="docs/images/web-en.webp" width="640" alt="The web app on a computer: tasks in the Move house project, with one task open">
  <img src="docs/images/phone-en.webp" width="188" alt="The same project on a phone">
</p>

Besides the web app, TaskIndex has a remote MCP server, so AI clients such as Claude can help you organize your tasks.

- **Plan a schedule:** set which task comes before which, and the timeline shows the ones that cannot slip (the critical path).
- **Undo what the AI got wrong:** tasks changed by AI are marked, and you can undo a whole batch of changes at once.
- **Regular reviews:** choose how often to look at each project. When it is time, the project appears in Review.

The whole system is one Cloudflare Worker: the transaction log is in a SQLite Durable Object, attachments are in R2, the sync core is portable TypeScript, and the MCP server is stateless. Daily R2 backups are built in, and you can add encrypted backups to GitHub (see [docs/backup.md](docs/backup.md)).

The web app is free. The iPhone app is a separate product, and some of its features may be paid (see iOS app below).

**How it is built:** I decide the features and design and do the acceptance checks. Most of the code is written by AI (Claude Code and Codex). Automated tests run before every update.

**Getting help:** If something in the code is broken, open an [issue](https://github.com/jacobhungcom/taskindex/issues). I don't offer hosting or one-to-one help with setup; if you get stuck, start with [Troubleshooting](#troubleshooting).

This is a translation of the [Traditional Chinese README](README.md). If the two differ, the Chinese version is the one to follow.

## For AI agents

If someone asked you, an AI agent, to deploy TaskIndex for them, follow "Deploy to your own Cloudflare account" below with these rules:

1. **Stop before step 7 and hand it to the user.** Whoever completes first-time setup owns the site, so the user has to choose the username and password. Do not choose for them or call the setup endpoint yourself. Give the user the address and ask them to fill in the page. You may ask which username they want, but never ask for the password in chat.
2. **Keep secrets out of chat.** Have the user save the admin token and setup code from step 6 in their password manager. Do not write them in chat, notes or logs.
3. **The user has to do two steps in the Cloudflare dashboard.** Turning on R2 (step 4) asks for a payment method, and choosing a `workers.dev` subdomain (step 5) may need the user to answer in person. Tell the user before you get to either one.
4. **On a machine without a browser, use an API token** instead of `wrangler login` (see step 2).

## Your data

You host and maintain the TaskIndex web app yourself. Before you put data in it, note the following:

- **Do not store secrets.** Passwords, API keys, ID numbers, medical or financial records do not belong in a task list.
- **AI clients see what you share with them.** When you connect an AI client to `/mcp`, the tasks it reads are sent to that AI provider and handled under its terms.
- **Data is not end-to-end encrypted.** Tasks and attachments are stored in your Cloudflare Durable Object and R2 bucket, protected by your account and tokens. Code running in your Worker can still read them and, technically, so can Cloudflare.
- **Some features always use Taipei time.** In the web app, "today" and overdue follow your browser's time zone. The parts the server does always use `Asia/Taipei`: the AI daily report, the time when AI completes a task, due notifications and quiet hours, subscribed calendars, and the time a task was created. You cannot change this yet, so in another time zone these times are shifted.
- **Maintenance is up to you.** You keep the admin token safe, install updates and look after backups (see [SECURITY.md](SECURITY.md) and [docs/backup.md](docs/backup.md)). This open source project comes with no warranty (sections 7 and 8 of the [license](LICENSE)).

## Deploy to your own Cloudflare account

You need Node.js 22 or later (check with `node -v`; `nvm use` picks it up from `.nvmrc`), git and a free Cloudflare account. Everything runs in your own account: a new deployment starts with an empty database, and nobody else can see your data. It takes about 15 minutes.

Run every command below in the cloned folder, the one that contains `wrangler.jsonc`. There `npx wrangler` uses the Wrangler version this project installs and finds its settings.

On Windows, use PowerShell. Where you see `export NAME=value`, type `$env:NAME="value"`; where you see `curl`, type `curl.exe`.

1. Get the code. `npm ci` is done when it ends without an error.

   ```sh
   git clone https://github.com/jacobhungcom/taskindex.git
   cd taskindex
   npm ci
   ```

2. Log in to Cloudflare. `login` opens your browser to approve access; `whoami` then shows the account you will deploy to.

   ```sh
   npx wrangler login
   npx wrangler whoami
   ```

   - **No browser on this machine** (a remote server, CI, or an AI agent's computer): `wrangler login` waits for a browser on the same machine and times out. Use an API token instead. In the dashboard open My Profile › API Tokens › Create Token, start from the "Edit Cloudflare Workers" template and check it includes Workers R2 Storage: Edit, then run `export CLOUDFLARE_API_TOKEN=<the token>` before the commands below.
   - **Several accounts:** if `whoami` lists more than one, choose the one to deploy to with `export CLOUDFLARE_ACCOUNT_ID=<its Account ID>`.

3. Optional: choose your own names in `wrangler.jsonc`. `name` is the Worker name and becomes part of your address (`https://NAME.YOUR-SUBDOMAIN.workers.dev`); `bucket_name` under `r2_buckets` is where attachments go. The defaults work if you have nothing with those names yet. Decide now: once you have data, a new name means a new, empty Worker or bucket.

4. Turn on R2, then create the attachment bucket.

   - **Turn on R2 first** if this account has never used it: in the [Cloudflare dashboard](https://dash.cloudflare.com/) open R2 Object Storage and follow the steps. Until you do, the command below fails with "Please enable R2 through the Cloudflare Dashboard" (code 10042).
   - **Heads-up on cost:** R2 is a paid service with a free monthly allowance, and turning it on asks for a payment method even if you never go over. A personal task list with attachments normally stays well inside the free allowance (the author has not gone over it), but check Keeping costs under control below and set a budget alert.
   - **Use your bucket name:** if you changed `bucket_name` in step 3, put that name in place of `gtd-attachments`.
   - **Answer "no" if Wrangler offers to add the bucket to your configuration** ("Would you like Wrangler to add it on your behalf?"). `wrangler.jsonc` already has it as `ATTACHMENTS`; a "yes" adds a second binding the app does not use.

   ```sh
   npx wrangler r2 bucket create gtd-attachments
   ```

5. Deploy. If your account has no `workers.dev` subdomain yet, Wrangler asks you to pick one; run this in an interactive terminal, because in a script or an agent session the question is answered "no" and the deploy stops. You can also pick the subdomain first in the dashboard (Workers & Pages). At the end it prints your address, `https://NAME.YOUR-SUBDOMAIN.workers.dev`; note it. Opening it takes you to the app at `/app/`.

   ```sh
   npx wrangler deploy
   ```

   Until step 6 is done, the site refuses first-time setup, so nobody can claim your instance before you do.

6. Set three secrets. Each `secret put` asks for a value and hides what you paste: paste it and press Enter. A secret takes effect right away, without another deploy.

   ```sh
   # prints a random admin token: save it in your password manager first
   node -p "require('crypto').randomBytes(32).toString('hex')"
   npx wrangler secret put ADMIN_TOKEN      # paste that token

   # prints a random setup code: save it too
   node -p "require('crypto').randomBytes(16).toString('hex')"
   npx wrangler secret put SETUP_CODE       # paste that code; it is only used once, in step 7

   npx wrangler secret put PUBLIC_APP_URL   # your address from step 5, e.g. https://NAME.YOUR-SUBDOMAIN.workers.dev (no /app/)
   ```

   Keep the admin token: you need it to connect AI clients and to get back into your account if you lose your password. Paste values without extra spaces. Use a long random setup code, not a short memorable one: until you finish step 7, anyone who knows your address and guesses the code could create the account first. Do not set `WEB_PASSWORD` on a new installation; it turns first-time setup off.

7. Open `https://NAME.YOUR-SUBDOMAIN.workers.dev/app/` (with the trailing slash). The page is titled "First-time setup" and has four fields: Username (3 to 32 characters: letters, digits, `.`, `_`, `-`), Password (at least 12 characters), Setup code, and Confirm new password (the same password again). Do this right after step 6. When it works, your empty list opens. If it does not, find the message in Troubleshooting below.

   Choose the username and password yourself: this step makes you the owner. If an AI agent is deploying for you, it should stop here and let you fill in the page. To change the username or password later, open Settings › Account & Security.

8. Optional: turn on authenticator codes or a passkey in Settings; connect an AI client to `/mcp` (see Remote MCP below). Passkeys belong to the address you create them on: if you later move to a custom domain, set `PUBLIC_APP_URL` to it and create the passkey there.

To check the Worker is up: `curl https://NAME.YOUR-SUBDOMAIN.workers.dev/health` answers `{"ok":true}`. That only means the Worker answers; it does not check your secrets.

### Updating to a new version

Your site does not update itself. To hear about new versions, open this repo on GitHub and choose **Watch › Custom › Releases**.

1. Read [CHANGELOG.md](CHANGELOG.md) for anything extra the new version needs.
2. In the folder you cloned, run:

   ```sh
   git pull
   npm ci
   npx wrangler deploy
   ```

3. Open `/app/` and do a hard refresh (Shift and the reload button) so the browser loads the new version.

Your tasks, attachments and secrets live in your Cloudflare account, not in the code, so they stay.

**If you edited `wrangler.jsonc` and `git pull` says "Your local changes … would be overwritten by merge":** put your changes aside, update, then bring them back.

```sh
git stash
git pull
git stash pop
```

Before you deploy, open `wrangler.jsonc` and check that `name` and `bucket_name` are still yours. With the wrong names you would deploy a separate, empty site or point at another attachment bucket. If `git stash pop` reports a CONFLICT, the file holds both versions: keep your names, take the new version of everything else, and delete the `<<<<<<<`, `=======` and `>>>>>>>` lines.

## Keeping costs under control

- **The Workers Free plan is enough for one person.** On Free, going over a daily limit makes requests fail until 00:00 UTC; it never creates a charge.
- **On the Workers Paid plan, usage above the included amounts is billed.** In the Cloudflare dashboard, set a spending limit (Billing › Spend Management) and a budget alert (Billing › Billable Usage › Create budget alert). The spending limit does not cover R2; the budget alert does. Blocking takes a little time, so the actual cost can go over the limit.
- **What the app already does:** sign-in endpoints allow about 30 requests a minute per IP address (Cloudflare counts per location, so a burst can get a few more through); a token only works for `me` and for users created with `POST /admin/tokens`, so made-up tokens cannot create new storage; attachments need a token and have a size limit; static files are free; preview URLs are turned off.
- **R2 needs a payment method.** It has a free monthly allowance; a personal task list normally stays inside it. The budget alert above covers R2, so set one even on the Free plan.
- **To see your usage:** Workers & Pages › your Worker › Metrics, and R2 › your bucket › Metrics.

## Troubleshooting

The web app is in English unless you switch it; the messages below are what it shows.

| What you see | Why | What to do |
| --- | --- | --- |
| `r2 bucket create` fails and mentions enabling R2 (code 10042) | R2 is not turned on for this account | Turn on R2 in the Cloudflare dashboard (R2 Object Storage; it asks for a payment method), then run step 4 again |
| `wrangler login` times out | No browser on this machine | Use an API token instead (step 2) |
| `wrangler deploy` stops at the `workers.dev` subdomain question | Not an interactive terminal | Run it in a terminal yourself, or pick the subdomain in the dashboard first (Workers & Pages) |
| You want a different username or password | | Settings › Account & Security |
| `wrangler deploy` fails and names the R2 bucket | The bucket does not exist in this account, or its name differs from `bucket_name` | Check `npx wrangler whoami`, then run step 4 with the name in `wrangler.jsonc` |
| `wrangler deploy` fails about migrations or Durable Objects | `migrations` in `wrangler.jsonc` was edited | Never edit `migrations`; put the block back as it is in this repo and deploy again |
| `wrangler deploy` stops while building (`build:web`, esbuild) | Node.js older than 22, or `npm ci` was skipped | Install Node.js 22, run `npm ci`, deploy again |
| `wrangler` says you are not logged in, uses the wrong account, or cannot find `wrangler.jsonc` | Login expired, several accounts, or you are in another folder | Go to the cloned folder; `npx wrangler login`, then `npx wrangler whoami` |
| The address shows "Not found" or a blank page | Old browser copy, or the app did not load | Open `https://NAME.YOUR-SUBDOMAIN.workers.dev/app/` with the trailing slash and hard-refresh. `npx wrangler tail` does not show these page loads |
| "Setup is unavailable. Ask the owner to configure a setup code." | `SETUP_CODE` is not set (you are the owner) | `npx wrangler secret put SETUP_CODE`, then submit the form again |
| "Login details are incorrect." on the First-time setup page | The setup code does not match | Paste the saved code again. If it is lost, set a new one with `npx wrangler secret put SETUP_CODE` |
| "Unable to complete the request. Please try again." on the First-time setup page | The two passwords differ, or the username breaks the rule in step 7 | Fix the fields and submit again |
| "Too many attempts. Try again in 15 minutes, or use a passkey." | 5 wrong passwords or setup codes from one IP address in 5 minutes, or 50 from all addresses together in 15 minutes | Wait 15 minutes. Setting a new `SETUP_CODE` does not lift the lock |
| "Too many requests from this network. Wait a minute and try again." | More than 30 sign-in requests in a minute from one IP address | Wait a minute. If it keeps happening, someone on that network (or an attacker) is sending many requests; check Settings › Devices & Connections › Security history |
| The page says "Log in to view your actions" or "First-time setup is closed. Please log in." on a new installation | Setup is already done, or closed by a `WEB_PASSWORD` secret or a token made with `POST /admin/tokens` | Log in with the account you created. On an installation with no data you can remove `WEB_PASSWORD` with `npx wrangler secret delete WEB_PASSWORD` |
| Lost password (and second factor) | | Get a reset code with the command below, then follow the steps under it |
| Lost the admin token | | Make a new one with `node -p "require('crypto').randomBytes(32).toString('hex')"`, then `npx wrangler secret put ADMIN_TOKEN`; the old one stops working, signed-in devices keep working |
| Due-date notifications have no links | `PUBLIC_APP_URL` is missing or not `https://` | `npx wrangler secret put PUBLIC_APP_URL` |
| Anything else | | Watch the live log with `npx wrangler tail` while you reproduce it, and check `/health` |

Reset code for a lost password:

```sh
curl -X POST https://NAME.YOUR-SUBDOMAIN.workers.dev/admin/recovery -H "Authorization: Bearer YOUR-ADMIN-TOKEN"
```

It answers `{"resetCode":"...","expiresInSeconds":900}`; `{"error":"Unauthorized"}` means the admin token is wrong. Then:

1. On the login page choose "Use reset code", paste the `resetCode` value and press "Log In". The code works once, for 15 minutes; asking for a new one cancels the old one.
2. Settings opens with "Set a new password to finish account recovery." Set the new password there.

More answers in the [FAQ](FAQ.md).

## Using the web app

The web app has Inbox, Calendar, Flagged, Projects, Tags, Completed and Dropped, Deleted and Conflicts views. A task has a name, dates, a flag, a location, tags, a note and one of four states (active, on hold, completed, dropped). Projects, folders and tags are created and edited in the sidebar. Search covers task names, notes and deleted items. Completing or deleting shows a notice with Undo. Changes from other devices appear right away; changes made offline are sent in order once you are back online.

Inbox and project views show subtasks as a tree you can expand or collapse. Drag a task onto the top or bottom edge of another row to reorder, onto its middle to make it a subtask, or onto a project or tag in the sidebar. Projects, folders and tags can be reordered or nested by dragging in the sidebar. `⌘`/`Ctrl`-click selects several tasks and `Shift`-click selects a range; dragging one row moves them all. After a drag, the notice offers Undo. On a phone, use "Move to…" in the task details, and "Move to folder…" in the project info.

Keyboard shortcuts:

| Key | Action |
| --- | --- |
| `⌘K` / `Ctrl+K` | Command palette: jump to a view, project, tag or task |
| `⌘K` / `Ctrl+K` → "Move to…" | Move the selected tasks to a project or the Inbox |
| `N` | Quick add a task |
| `/` | Search tasks |
| `↑` / `↓` | Move the selection in the list |
| `Enter` | Add a task below the selected one, at the same level |
| `⇧I` (`Shift+I`) | Show or hide the task details |
| `⌥↑` / `⌥↓` (`Alt` on Windows) | Move the task up or down within its container |
| `⌥→` / `⌥←` (`Alt` on Windows) | Indent the task under the one above, or outdent it |
| `Space`, `F`, `Backspace` | Complete or reopen, flag or unflag, delete the selected tasks |
| `Esc`, `?` | Close the inspector or overlay, show the shortcut list |

Single-key shortcuts do nothing while a text field has focus; `Esc` and `⌘K` / `Ctrl+K` still work. The current view and selected task are kept in the URL hash, so reloading or going back returns to the same screen. Logging out revokes this browser's token; if changes have not synced yet, the app asks first.

## Local development (for contributors)

If you only want to host TaskIndex, you can skip this section. Before sending a pull request, read [CONTRIBUTING.md](CONTRIBUTING.md).

Requires Node.js 22 and npm. From the repository root:

```sh
npm ci
npm run setup
npm run dev
```

Open `http://127.0.0.1:8787/app/`, enter the local setup code printed by setup, and choose a username and password (at least 12 characters). Setup creates `.dev.vars` with random `ADMIN_TOKEN` and `SETUP_CODE`, without `WEB_PASSWORD`. It refuses to overwrite an existing file, never prints the admin token, and creates the file with owner-only permissions. Keep it private; it is ignored by Git. Existing installations should keep their current `.dev.vars` and use their existing login.

Worker configuration:

| Binding | Purpose |
| --- | --- |
| `PUBLIC_APP_URL` (secret) | Your public site origin, without `/app/`. HTTPS, or HTTP on localhost/127.0.0.1. Missing/invalid values omit notification links and use a generic geocoder User-Agent. |
| `DEFAULT_USERNAME` (optional secret) | Legacy `WEB_PASSWORD` fallback username; defaults to `admin`. Stored account usernames take precedence. |
| `SETUP_CODE` (secret) | Required code for first account creation, including localhost when configured. Configure with `wrangler secret put SETUP_CODE` for your own deployment. Without it, remote first-time setup is refused; localhost/127.0.0.1 may initialize without a code. Existing accounts do not need it to log in. |
| `ADMIN_TOKEN` (secret) | Administration credential; generated locally by setup. Never publish it. |
| `WEB_PASSWORD` (optional legacy secret) | Existing installations only. New installations use first-time setup; setting this value disables that setup flow. |

Locally these values live in `.dev.vars`; in production set them with `npx wrangler secret put`, as in the deploy steps above. The local setup script does not create Cloudflare resources, deploy, or modify Wrangler configuration. Wrangler uses local Durable Object and R2 simulations during `npm run dev`.

## Tests

- All tests: `npm test`
- One test file: `npx vitest run test/api.test.ts`
- One named test: `npx vitest run test/api.test.ts -t 'requires a live token'`
- Type check: `npx tsc --noEmit`
- Local MCP end-to-end smoke: `ADMIN_TOKEN=... node scripts/mcp-smoke.mjs` (requires local Wrangler)
- All smoke and browser end-to-end tests: `./scripts/e2e-all.sh` (needs Playwright Chromium, `age`/`age-keygen`, and a `WEB_PASSWORD` line with any local test password in `.dev.vars`; it lists anything missing before it starts)

Tests use Cloudflare's Vitest plugin and local bindings. In a second terminal, with `wrangler dev` running, run the curl smoke test with the same admin secret as `.dev.vars`:

```sh
ADMIN_TOKEN='replace-with-a-long-random-secret' ./scripts/smoke.sh
```

Set `BASE_URL` if the local Worker uses a different address. Each step prints PASS or FAIL and exits nonzero on failure.

`e2e-all.sh` gives smoke, MCP smoke and each browser test its own fresh Wrangler `--persist-to` folder and starts a local server for it; each browser test runs twice on the same database. Keeping them apart stops old test data from piling up in the sidebar and test names from clashing. Screenshots and Wrangler logs go to the system temp folder. Scripts that write test data refuse any `BASE_URL` that is not localhost: never run them against a real deployment.

## API notes

Create a device or AI token with `POST /admin/tokens`, using `Authorization: Bearer <ADMIN_TOKEN>` and body `{"kind":"device","name":"my-device"}`. Optional `userId` defaults to `me`; another `userId` is registered when its first token is created, and tokens for unregistered names are refused. Save the returned token: its plaintext is returned only at creation. Revoke it with `POST /admin/tokens/<id>/revoke`. Send a device token in the Bearer header for `/v1/tx` and attachments. AI tokens work only on `/mcp`. `deviceId` on stored transactions comes from the token ID, never the request body. Attachment names are lowercase SHA-256 hex digests of the uploaded bytes.

Browser WebSockets cannot set an Authorization header, so first call `POST /v1/ws-ticket` with the Bearer token. It returns `{ticket, expiresAt}`: a ticket valid for 60 seconds and usable once. Then connect to `/v1/ws?ticket=<ticket>`. Long-lived tokens are never accepted in the URL. A revoked token's unused tickets stop working. The WebSocket sends `{"type":"head","head":<seq>,"lastTxId":"..."}` when new transactions are committed.

## Remote MCP

Create one AI token per client, so you can revoke each one separately:

1. In the web app, open Settings › Devices & Connections and find "AI connections".
2. Enter a name such as `Claude Code`, choose the scope, and press "Create AI token". Choose read-only if the AI should see your tasks but not change them.
3. Copy the token and keep it safe; it is shown only once. The MCP address is just below, with its own copy button.

For Claude Code, run this with your address and token:

```sh
claude mcp add --transport http taskindex https://NAME.YOUR-SUBDOMAIN.workers.dev/mcp --header "Authorization: Bearer YOUR-AI-TOKEN"
```

Other AI clients need the same address and header; `/mcp` uses Streamable HTTP. A device token cannot access `/mcp`.

You can also create the token from a script, with the admin token:

```sh
curl -X POST https://NAME.YOUR-SUBDOMAIN.workers.dev/admin/tokens \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"kind":"ai","name":"Claude Code","userId":"me"}'
```

The tools cover task query, create, update, move, complete, delete and restore; project, folder and tag query, create and update; and read-only conflict listing. `move_task` accepts a target location and optional `before` or `after` sibling ID. Write tools accept an optional `idempotencyKey`; reuse the same key and arguments when retrying a tool call. They also accept `batchId`: pass one shared value for writes in the same AI conversation request so you can undo them together. Without `batchId`, each write receives its own request ID. Task date fields use local floating time `YYYY-MM-DDTHH:mm` without a timezone.

## iOS app

The iPhone app ([App Store](https://apps.apple.com/app/id6831027944)) is a separate product. Its code is not in this repository, and some of its features may be paid. It syncs through your own iCloud, so its tasks do not appear in the web app or reach AI clients. A later version will be able to connect to your self-hosted TaskIndex. Until then, you can open your web app in the browser on your iPhone.

## Tips

Every feature of the TaskIndex web app is free and will stay free. If it helps you, you can leave a tip on [Ko-fi](https://ko-fi.com/jacobhung); tips help pay for the yearly Apple developer fee, the subscriptions used for development, and the time that goes into the app. Tips do not unlock anything.

## License

[Apache License 2.0](LICENSE). Icons and map data from other projects are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The license does not grant use of the TaskIndex name or icon (section 6): if you publish your own version, give it another name.

**Using the code:** you may use it, change it and use it commercially. When you distribute the original or a changed version, include the [LICENSE](LICENSE), keep the author and source in [NOTICE](NOTICE), and state which files you changed (section 4).

You do not need to credit anyone when you only run it for yourself. If you would like to mention it on your site, in an article or in your project, I would be glad. You can copy this line:

```md
Built with [TaskIndex](https://github.com/jacobhungcom/taskindex) by Jacob Hung
```

GTD® and Getting Things Done® are registered trademarks of the David Allen Company. TaskIndex is an independent project; it is not affiliated with, sponsored by or endorsed by the David Allen Company.

To report a security problem, see [SECURITY.md](SECURITY.md).
