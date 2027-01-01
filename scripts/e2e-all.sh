#!/usr/bin/env bash
# Run each local smoke/e2e script against its own fresh Wrangler persistence directory.
# Simulated data accumulates between runs; a long sidebar and reused test text can change UI targeting.
set -euo pipefail

cd "$(dirname "$0")/.."
if [[ ! -f .dev.vars ]]; then
  echo 'FAIL .dev.vars is required' >&2
  exit 1
fi
set -a
# shellcheck disable=SC1091
. ./.dev.vars
set +a

# Preflight: say everything that is missing at once, before starting any server.
missing=()
[[ -n "${ADMIN_TOKEN:-}" ]] || missing+=('ADMIN_TOKEN in .dev.vars (npm run setup creates it)')
[[ -n "${WEB_PASSWORD:-}" ]] || missing+=('WEB_PASSWORD in .dev.vars: a local-only test password the browser tests sign in with as DEFAULT_USERNAME (owner); with it set, local npm run dev skips first-time setup and you sign in with it too')
command -v age >/dev/null 2>&1 && command -v age-keygen >/dev/null 2>&1 || missing+=('age and age-keygen for the backup drill (macOS: brew install age; Debian/Ubuntu: apt install age)')
node -e "const fs=require('fs');process.exit(fs.existsSync(require('playwright').chromium.executablePath())?0:1)" 2>/dev/null || missing+=('Playwright Chromium (npx playwright install chromium)')
if (( ${#missing[@]} )); then
  printf 'FAIL missing before e2e can run:\n' >&2
  printf '  - %s\n' "${missing[@]}" >&2
  exit 1
fi

e2e_port="${E2E_PORT:-8787}"
export BASE_URL="http://127.0.0.1:${e2e_port}"
server_pid=''
server_log=''
stop_server() {
  if [[ -n "$server_pid" ]]; then
    kill "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
    server_pid=''
  fi
}
trap stop_server EXIT INT TERM

run_case() {
  local name="$1" repeats="$2"
  shift 2
  local persistence
  persistence="$(mktemp -d "${TMPDIR:-/tmp}/gtd-e2e-${name}-XXXXXXXX")"
  export E2E_PERSISTENCE="$persistence"
  server_log="${persistence}/wrangler.log"
  echo "START ${name} (fresh local state: ${persistence})"
  local extra=(--local)
  if [[ "$name" == 'web-auth-setup-e2e' ]]; then
    local empty_env="${persistence}/empty.env"
    printf 'WEB_PASSWORD=\nSETUP_CODE=local-e2e-setup-code\n' >"$empty_env"
    extra=(--local --env-file "$empty_env")
  fi
  ./node_modules/.bin/wrangler dev --ip 127.0.0.1 --port "$e2e_port" \
    "${extra[@]}" --persist-to "$persistence" --var ALLOW_HTTP_CALENDAR:1 --var ALLOW_HTTP_NOTIFY:1 --var NOTIFY_RETRY_MS:200,400,600 --log-level error --show-interactive-dev-session=false \
    >"$server_log" 2>&1 &
  server_pid=$!
  local ready=0
  for ((i=0;i<160;i++)); do
    if curl -fsS --max-time 1 "${BASE_URL}/health" >/dev/null 2>&1; then ready=1; break; fi
    if ! kill -0 "$server_pid" 2>/dev/null; then break; fi
    sleep .25
  done
  if [[ "$ready" -ne 1 ]]; then
    echo "FAIL ${name}: local Wrangler did not become ready (${server_log})" >&2
    tail -40 "$server_log" >&2 || true
    return 1
  fi
  for ((run=1;run<=repeats;run++)); do
    echo "RUN ${name} ${run}/${repeats}"
    if ! "$@"; then
      echo "FAIL ${name} run ${run}/${repeats} (${server_log})" >&2
      tail -40 "$server_log" >&2 || true
      return 1
    fi
  done
  stop_server
  echo "PASS ${name} ${repeats}/${repeats}"
}

run_case web-ime-e2e 2 node scripts/web-ime-e2e.mjs
run_case web-cache-e2e 2 node scripts/web-cache-e2e.mjs
run_case web-sync-perf-e2e 2 node scripts/web-sync-perf-e2e.mjs
run_case backup-drill 1 node scripts/backup-drill.mjs
run_case web-backup-e2e 2 node scripts/web-backup-e2e.mjs
run_case web-settings-e2e 2 node scripts/web-settings-e2e.mjs
run_case web-completed-projects-e2e 2 node scripts/web-completed-projects-e2e.mjs
run_case web-devices-e2e 2 node scripts/web-devices-e2e.mjs
run_case web-auth-e2e 1 node scripts/web-auth-e2e.mjs
run_case web-auth-setup-e2e 1 env AUTH_SETUP=1 node scripts/web-auth-e2e.mjs
run_case smoke 1 ./scripts/smoke.sh
run_case mcp-smoke 1 node scripts/mcp-smoke.mjs
run_case web-unknown-tag-e2e 2 node scripts/web-unknown-tag-e2e.mjs
run_case web-xss-e2e 2 node scripts/web-xss-e2e.mjs
run_case web-onboarding-e2e 2 node scripts/web-onboarding-e2e.mjs
run_case web-e2e 2 node scripts/web-e2e.mjs
run_case web-cleanup-e2e 2 node scripts/web-cleanup-e2e.mjs
run_case web-edit-e2e 2 node scripts/web-edit-e2e.mjs
run_case web-inline-title-e2e 2 node scripts/web-inline-title-e2e.mjs
run_case web-sibling-select-e2e 2 node scripts/web-sibling-select-e2e.mjs
run_case web-location-picker-e2e 2 node scripts/web-location-picker-e2e.mjs
run_case web-tag-comma-e2e 2 node scripts/web-tag-comma-e2e.mjs
run_case web-fixes-e2e 2 node scripts/web-fixes-e2e.mjs
run_case web-ui-e2e 2 node scripts/web-ui-e2e.mjs
run_case web-bugfix-e2e 2 node scripts/web-bugfix-e2e.mjs
run_case web-drag-e2e 2 node scripts/web-drag-e2e.mjs
run_case web-swipe-e2e 2 node scripts/web-swipe-e2e.mjs
run_case web-delete-e2e 2 node scripts/web-delete-e2e.mjs
run_case web-url-e2e 2 node scripts/web-url-e2e.mjs
run_case web-i18n-e2e 2 node scripts/web-i18n-e2e.mjs
run_case web-layout-e2e 2 node scripts/web-layout-e2e.mjs
run_case web-view-options-e2e 2 node scripts/web-view-options-e2e.mjs
run_case web-outline-e2e 2 node scripts/web-outline-e2e.mjs
run_case web-inspector-e2e 2 node scripts/web-inspector-e2e.mjs
run_case web-inspector-layout-e2e 2 node scripts/web-inspector-layout-e2e.mjs
run_case web-sidebar-e2e 2 node scripts/web-sidebar-e2e.mjs
run_case web-folder-e2e 2 node scripts/web-folder-e2e.mjs
run_case web-review-e2e 2 bash -c 'node scripts/web-review-cache-e2e.mjs && node scripts/web-review-e2e.mjs'
run_case web-overdue-e2e 2 node scripts/web-overdue-e2e.mjs
run_case web-attachments-e2e 2 node scripts/web-attachments-e2e.mjs
run_case web-place-kind-e2e 2 node scripts/web-place-kind-e2e.mjs
run_case web-places-e2e 2 node scripts/web-places-e2e.mjs
run_case web-tag-kind-e2e 2 node scripts/web-tag-kind-e2e.mjs
run_case web-tag-info-e2e 2 node scripts/web-tag-info-e2e.mjs
run_case web-timer-tag-e2e 2 node scripts/web-timer-tag-e2e.mjs
run_case web-perspective-scope-e2e 2 node scripts/web-perspective-scope-e2e.mjs
run_case web-focus-e2e 2 node scripts/web-focus-e2e.mjs
run_case web-focus-group-e2e 2 node scripts/web-focus-group-e2e.mjs
run_case web-perspective-e2e 2 node scripts/web-perspective-e2e.mjs
run_case web-perspective-editor-e2e 2 node scripts/web-perspective-editor-e2e.mjs
run_case web-link-e2e 2 node scripts/web-link-e2e.mjs
run_case web-mobile-sync-e2e 2 node scripts/web-mobile-sync-e2e.mjs
run_case web-mobile-bar-e2e 2 node scripts/web-mobile-bar-e2e.mjs
run_case web-repeat-e2e 2 node scripts/web-repeat-e2e.mjs
run_case web-breadcrumb-e2e 2 node scripts/web-breadcrumb-e2e.mjs
run_case web-undo-e2e 2 node scripts/web-undo-e2e.mjs
run_case web-calendar-view-e2e 2 node scripts/web-calendar-view-e2e.mjs
run_case web-ical-e2e 2 node scripts/web-ical-e2e.mjs
run_case web-notify-e2e 2 node scripts/web-notify-e2e.mjs
run_case web-timeline-e2e 2 node scripts/web-timeline-e2e.mjs
run_case web-timeline-relations-e2e 2 node scripts/web-timeline-relations-e2e.mjs
run_case web-timeline-bar-drag-e2e 2 node scripts/web-timeline-bar-drag-e2e.mjs
run_case web-critical-path-e2e 2 node scripts/web-critical-path-e2e.mjs
run_case web-duplicate-e2e 2 node scripts/web-duplicate-e2e.mjs
run_case web-convert-e2e 2 node scripts/web-convert-e2e.mjs
run_case web-ai-undo-e2e 2 node scripts/web-ai-undo-e2e.mjs
run_case web-ai-notes-e2e 2 node scripts/web-ai-notes-e2e.mjs
echo 'PASS e2e-all'
