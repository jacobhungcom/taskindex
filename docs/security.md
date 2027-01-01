# How TaskIndex protects your account and data

This page describes what the code does today. To report a problem, see [SECURITY.md](../SECURITY.md).

## What it does not do

- **No end-to-end encryption.** The server has to read your tasks to answer AI clients, build reports and send due-date notifications. Code running in your Worker can read them and so, technically, can Cloudflare.
- **Your Cloudflare account is the master key.** Whoever controls it controls the deployment and its data. Turn on two-factor authentication there.

## Signing in

| Method | How it works |
| --- | --- |
| Passkey | Bound to your site's address, so a look-alike site cannot use it |
| Password | Stored as a salted PBKDF2-SHA256 hash, never as text; 12 characters or more |
| Authenticator code (TOTP) | Each code works once |
| Recovery codes | Ten one-time codes, stored as hashes and shown once |
| Reset code | Issued with `ADMIN_TOKEN`, valid for 15 minutes, works once, and only lets you set a new password |

Once you add a passkey or turn on authenticator codes, the password alone is no longer enough.

Failed attempts are limited: 5 in 5 minutes from one IP address, or 50 in 15 minutes in total, lock password sign-in for 15 minutes. Passkeys keep working during a lock. Creating the first account on a public address needs the `SETUP_CODE` you set, and setup closes after that.

## Tokens

Every browser, phone and AI client has its own token. The server stores only a SHA-256 hash of it, and you can revoke each one in Settings › Devices & Connections.

| Token | What it can reach |
| --- | --- |
| Device | The app's own API. Expires after 90 days without use, unless you turn that off |
| AI | Only `/mcp`. A read-only token cannot change anything. Does not expire by itself |
| Backup | Only reads transactions and attachments. Does not expire by itself |
| `ADMIN_TOKEN` | The `/admin/*` endpoints: create and revoke tokens, issue reset codes, run backups and look up restore points |

- Tokens travel only in the `Authorization` header. A WebSocket uses a ticket that lasts 60 seconds and works once.
- Sensitive actions, such as adding a client or exporting your data, ask you to confirm it is you if you have not done so in the last 10 minutes.
- Sign-ins, new devices, revoked tokens and password changes are recorded for 180 days in Settings.

## Data

- Changes are added to a log that has no edit or delete endpoint, so a mistake can be traced and undone. Deleted tasks therefore stay in the log.
- [Notes for AI](ai-notes.md) are kept outside that log, so an earlier version can be deleted for good. Text that looks like a password or key is refused, but the check cannot catch everything.
- Attachments need a token to download. Only common image types open in the browser; everything else is downloaded.
- Backups are described in [backup.md](backup.md).

## Web app

- Text from tasks, calendars and AI clients is escaped before it is shown. Automated tests put hostile text in these fields.
- A Content Security Policy blocks scripts from other sites and stops other sites from embedding the app. Inline styles are still allowed.
- Links accept web addresses and app links, not `javascript:`, `file:` or `data:`.

## Connections to other services

The server or your browser contacts these only when you use the feature:

| Feature | Service | What it receives |
| --- | --- | --- |
| Looking up a place | OpenStreetMap Nominatim | The address or coordinates you look up |
| Map | OpenStreetMap tiles | The map area you view, and your IP address |
| Calendar feed | The address you enter | A request for the feed |
| Due-date and security notifications | The webhook you enter | The notification, signed with HMAC-SHA256 |

Calendar and webhook addresses must use HTTPS. A calendar feed may redirect up to four times, each time to another HTTPS address. Webhook redirects are not followed.
