# FAQ

## Getting started

### What is TaskIndex?

A GTD task manager you host yourself. The backend is a Cloudflare Worker; the web app runs at `/app/`. There is also an iPhone app; it syncs through iCloud, and a later version will be able to connect to your server. Your AI assistant can read and write your tasks through the built-in MCP server.

### Who is it for?

One person per deployment: one account, a few devices (phone, laptop, browser) and your own AI clients. It is not a multi-user SaaS. See [docs/why-cloudflare.md](docs/why-cloudflare.md) for why it is built this way.

### What do I need to run it?

Node.js 22 and a Cloudflare account. Follow "Deploy to your own Cloudflare account" in the [README](README.en.md): log in with Wrangler, create an R2 bucket, deploy, set the `ADMIN_TOKEN`, `SETUP_CODE` and `PUBLIC_APP_URL` secrets, then create your account with the setup code. If a step fails, see Troubleshooting there.

### Does it cost money?

It is designed for Cloudflare's free plan at personal scale (Workers, SQLite-backed Durable Objects, R2). Check Cloudflare's current pricing page for the limits that apply to your account.

### I forgot my setup code.

Set a new one: `npx wrangler secret put SETUP_CODE`. The setup code is only used to create the first account; existing accounts log in without it.

### How do I update to a newer version?

Your site does not update itself. Check [CHANGELOG.md](CHANGELOG.md) for anything extra to do, run `git pull`, `npm ci` and `npx wrangler deploy`, then hard-refresh `/app/`. Your data stays as it is. [Updating to a new version](README.en.md#updating-to-a-new-version) has the details, including how to hear about new versions and what to do when `git pull` stops because you edited `wrangler.jsonc`.

## Your data

### Where is my data stored?

Only in your own Cloudflare account: tasks in a SQLite Durable Object, attachments in your R2 bucket. A new deployment starts with an empty database.

### Can I delete something for good?

Deleting moves the item to Deleted, where you can restore it. After 30 days it no longer appears there. The underlying transaction log is append-only, so the history stays; see [docs/trash.md](docs/trash.md).

### Are there backups?

Three layers, described in [docs/backup.md](docs/backup.md):

1. Cloudflare's 30-day point-in-time recovery for Durable Objects. The app can only look up a restore point; restoring is a manual step (see [docs/backup.md](docs/backup.md)).
2. A nightly snapshot to your R2 bucket.
3. An optional encrypted copy to a private GitHub repository.

You can also export everything from Settings as JSONL plus CSV files for tasks, projects and tags.

## Sync and offline

### Does it work offline?

Yes. Changes you make while offline are queued in the browser and sent in order when the connection returns. Confirmed history is cached locally, so a reload only downloads new changes.

### What happens if I edit the same task on two devices?

Each field merges on its own. If two devices change the same field at the same time, the later edit wins and the other value is kept as a conflict you can review in the Conflicts view. Details are in [docs/sync-core-v0.md](docs/sync-core-v0.md).

## AI and MCP

### How do I connect Claude or another AI?

In the web app, open Settings › Devices & Connections and create an AI token for each AI client, then point the client at `https://YOUR-WORKER/mcp` with that token in the `Authorization` header. [Remote MCP in the README](README.en.md#remote-mcp) shows the command for Claude Code; other clients need the same address and header.

### Can I tell what the AI changed?

Yes. Changes made through MCP carry an AI marker in the web app. Each AI client has its own token, so you can revoke one without affecting the others.

## Security

### How is my account protected?

Password login with optional authenticator codes (TOTP), passkeys and recovery codes. Each browser or device gets its own token that you can revoke from Settings. Repeated failed logins lock password login for 15 minutes; passkeys keep working. More in [docs/security.md](docs/security.md).

### I am locked out of my account.

Wait 15 minutes if you hit the failed-login limit. If you lost your password and second factor, the deployment owner can issue a one-time reset code with the admin token (`POST /admin/recovery`, valid for 15 minutes) and use it to set a new password. See [docs/security.md](docs/security.md).

### Should I share my ADMIN_TOKEN?

No. It can create tokens and reset the account. Keep it in a password manager and never commit it.

## Using the app

### Are there keyboard shortcuts?

Yes. Press `?` in the web app, or see the shortcut table in the [README](README.en.md). `⌘K` / `Ctrl+K` opens the command palette.

### Which languages are supported?

English and Traditional Chinese, on both the web app and the iPhone app.
