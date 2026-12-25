# Contributing

Thanks for looking. TaskIndex is a one-person project, so reviews are best effort and may take a while.

## Before you start

- **Bug reports** are welcome as issues. Say what you did, what you expected and what happened, plus your browser and the commit you run.
- **Security problems** do not go in issues: see [SECURITY.md](SECURITY.md).
- **Small fixes** (typos, clear bugs, a missing translation) can go straight to a pull request.
- **Bigger changes** (a new feature, a new screen, a change to the data format or the API): open an issue first and describe the problem you want to solve. A pull request that has not been discussed may be declined even if the code is good, because every feature has to be maintained afterwards.
- **Out of scope here:** the iPhone app (closed source, not in this repository) and the TaskIndex name and icon (see the License section of the [README](README.en.md)).

## Set up

Follow "Local development (for contributors)" in the [README](README.en.md): Node.js 22, then `npm ci`, `npm run setup`, `npm run dev`. Nothing in that setup touches a Cloudflare account.

## Checks before a pull request

CI runs these on every pull request; run them locally first:

```sh
npx tsc --noEmit
npm run build:web
npm test
```

If you change the web app, also run the browser end-to-end tests: `bash scripts/e2e-all.sh`. It needs a `WEB_PASSWORD` line in `.dev.vars` (any local test password), `age`, and Playwright Chromium (`npx playwright install chromium`); it lists whatever is missing before it starts. Each test gets a fresh local database.

Never point a test script at a deployment you use for real data: the transaction log is append-only, so test data cannot be deleted. Scripts that write test data refuse any `BASE_URL` that is not localhost.

## Rules the code relies on

Breaking one of these breaks sync or security, so a pull request that does will be asked to change:

1. **The transaction log is append-only.** No endpoint updates or deletes stored transactions.
2. **Merge logic lives only in `src/core/`.** The Worker, the Durable Object and the web app interpret payloads through the shared core, never with their own copy. `src/core` must stay deterministic: no `Date.now`, `new Date(`, `Intl`, `localeCompare`, `Math.random`, `cloudflare:` or `node:` (a test checks this). Callers pass the time in.
3. **`src/protocol.ts` imports nothing Cloudflare-specific**, so the transport can move to another backend.
4. **Long-lived tokens only travel in the `Authorization` header.** WebSockets use the one-time ticket from `POST /v1/ws-ticket`; never put a token in a URL.
5. **`deviceId` comes from the token**, never from the request body.

## Style

- Interface text goes through `src/web/i18n.ts`, in both English and Traditional Chinese (`zh-TW`). If you cannot write one of them, leave a note in the pull request.
- Words on screen follow `docs/terms.md`; data field names are never renamed.
- Visual changes follow `docs/design.md` (black, grey and white; the shared icon set). For a new screen, describe or sketch it in the issue before writing code.
- Keep changes small and focused; one pull request per problem.
- Tests and screenshots use made-up data only: no real names, addresses or tasks.

## License

By submitting a contribution you agree that it is licensed under the [Apache License 2.0](LICENSE), as section 5 of the license says. There is no separate contributor agreement. You are responsible for having the right to submit what you send, including code written with AI tools.
