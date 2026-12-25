// Imported first by every script that writes test data. They sign in to the web app or create
// tokens, and the transaction log is append-only: run against a real deployment, their test tasks
// could never be deleted. So they refuse any BASE_URL that is not this machine.
// smoke.sh and mcp-smoke.mjs are not guarded: they write only to a separate `smoke` user.
const raw = process.env.BASE_URL;
if (raw) {
  let host = '';
  try { host = new URL(raw).hostname; } catch {}
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) {
    console.error(`FAIL refusing to run against ${raw}: this script writes test data and only runs against a local server (npm run dev).`);
    process.exit(2);
  }
}
