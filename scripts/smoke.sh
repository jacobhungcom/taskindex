#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${BASE_URL:-http://127.0.0.1:8787}"
: "${ADMIN_TOKEN:?Set ADMIN_TOKEN to the same value as .dev.vars}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
pass() { printf 'PASS %s\n' "$1"; }
fail() { printf 'FAIL %s\n' "$1" >&2; exit 1; }
request() {
  local method="$1" path="$2" output="$3"
  shift 3
  curl --silent --show-error --output "$output" --write-out '%{http_code}' --request "$method" "$BASE_URL$path" "$@"
}
status="$(request GET /health "$tmp/health")"
[[ "$status" == 200 ]] && pass health || fail health
status="$(request POST /admin/tokens "$tmp/token" -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' --data "{\"kind\":\"device\",\"name\":\"smoke\",\"userId\":\"${SMOKE_USER:-smoke}\"}")"
[[ "$status" == 201 ]] || fail 'create token'
token="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["token"])' "$tmp/token")"
[[ -n "$token" ]] && pass 'create token' || fail 'create token'
id="$(node -e 'console.log(crypto.randomUUID())')" # not uuidgen: many Linux systems lack it
printf '{"transactions":[{"id":"%s","hlc":"0000000000001.0000.smoke","parents":[],"payload":{"v":1,"ops":[{"op":"create","entity":"task","id":"%s","fields":{"name":"Smoke task","location":{"kind":"inbox"}}}]}}]}' "$id" "$id" > "$tmp/tx.json"
status="$(request POST /v1/tx "$tmp/append" -H "Authorization: Bearer $token" -H 'Content-Type: application/json' --data-binary "@$tmp/tx.json")"
[[ "$status" == 200 ]] && python3 -c 'import json,sys; assert json.load(open(sys.argv[1]))["results"][0]["status"] == "inserted"' "$tmp/append" && pass append || fail append
status="$(request POST /v1/tx "$tmp/duplicate" -H "Authorization: Bearer $token" -H 'Content-Type: application/json' --data-binary "@$tmp/tx.json")"
[[ "$status" == 200 ]] && python3 -c 'import json,sys; assert json.load(open(sys.argv[1]))["results"][0]["status"] == "duplicate"' "$tmp/duplicate" && pass duplicate || fail duplicate
status="$(request GET '/v1/tx?after=0&limit=500' "$tmp/pull" -H "Authorization: Bearer $token")"
[[ "$status" == 200 ]] && python3 -c 'import json,sys; assert any(t["id"] == sys.argv[2] for t in json.load(open(sys.argv[1]))["transactions"])' "$tmp/pull" "$id" && pass pull || fail pull
printf 'GTD smoke attachment %s\n' "$id" > "$tmp/attachment"
sha="$(shasum -a 256 "$tmp/attachment" | cut -d ' ' -f 1)"
status="$(request PUT "/v1/attachments/$sha" "$tmp/upload" -H "Authorization: Bearer $token" -H 'Content-Type: text/plain' --data-binary "@$tmp/attachment")"
[[ "$status" == 201 || "$status" == 200 ]] && pass upload || fail upload
status="$(request GET "/v1/attachments/$sha" "$tmp/download" -H "Authorization: Bearer $token")"
[[ "$status" == 200 ]] && cmp -s "$tmp/attachment" "$tmp/download" && pass 'download compare' || fail 'download compare'

status="$(request POST /admin/tokens "$tmp/ai-token" -H "Authorization: Bearer $ADMIN_TOKEN" -H 'Content-Type: application/json' --data "{\"kind\":\"ai\",\"name\":\"smoke-ai\",\"userId\":\"${SMOKE_USER:-smoke}\"}")"
[[ "$status" == 201 ]] || fail 'create AI token'
ai_token="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["token"])' "$tmp/ai-token")"
for pair in 'GET /v1/tx' 'POST /v1/tx' 'POST /v1/ws-ticket' "PUT /v1/attachments/$sha" "GET /v1/attachments/$sha" "HEAD /v1/attachments/$sha"; do
  read -r method path <<< "$pair"
  status="$(request "$method" "$path" "$tmp/forbidden" -H "Authorization: Bearer $ai_token")"
  [[ "$status" == 403 ]] && pass "AI forbidden $method $path" || fail "AI forbidden $method $path"
done
