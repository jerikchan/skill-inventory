#!/bin/sh
# Exercises the client read API against a running server.
# Usage: SERVER_URL=http://localhost:3000 SKILL_API_TOKEN=... sh docs/demo.sh
set -eu

server_url="${SERVER_URL:-http://localhost:3000}"
token="${SKILL_API_TOKEN:?Set SKILL_API_TOKEN}"

auth="Authorization: Bearer ${token}"

fail() {
  printf 'demo: %s\n' "$1" >&2
  exit 1
}

# A12: a missing token and a wrong token are both unauthorized.
status=$(curl -s -o /dev/null -w '%{http_code}' "${server_url}/api/v1/skills")
[ "${status}" = "401" ] || fail "missing token returned ${status}, want 401"

status=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer wrong-token" "${server_url}/api/v1/skills")
[ "${status}" = "401" ] || fail "wrong token returned ${status}, want 401"

# A6, A16: the list responds 200 and contains a skills array.
body=$(curl -s -H "${auth}" "${server_url}/api/v1/skills")
printf '%s' "${body}" | grep -q '"skills"' || fail "list response has no skills array: ${body}"

# A7: an unknown slug and a slug that cannot exist both read as not found.
status=$(curl -s -o /dev/null -w '%{http_code}' -H "${auth}" "${server_url}/api/v1/skills/does-not-exist")
[ "${status}" = "404" ] || fail "unknown slug returned ${status}, want 404"

status=$(curl -s -o /dev/null -w '%{http_code}' -H "${auth}" "${server_url}/api/v1/skills/Bad%20Slug")
[ "${status}" = "404" ] || fail "invalid slug returned ${status}, want 404"

printf 'demo: ok\n'
