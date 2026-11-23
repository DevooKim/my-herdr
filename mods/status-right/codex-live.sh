#!/bin/sh
# codex app-server에 account/rateLimits/read를 요청해 id 2의 응답 줄을 출력한다.
# 서버는 stdin이 닫히면 끝나므로 응답이 올 때까지(최대 10초) 입력을 열어 둔다.
set -u
command -v codex >/dev/null 2>&1 || exit 0
out=$(mktemp "${TMPDIR:-/tmp}/codex-limits.XXXXXX") || exit 0
trap 'rm -f "$out"' EXIT
{
  printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"clientInfo":{"name":"agent-usage","version":"1.0"}}}'
  printf '%s\n' '{"jsonrpc":"2.0","method":"initialized"}'
  printf '%s\n' '{"jsonrpc":"2.0","id":2,"method":"account/rateLimits/read"}'
  i=0
  while [ ! -s "$out" ] && [ "$i" -lt 40 ]; do
    sleep 0.25
    i=$((i + 1))
  done
} | codex app-server 2>/dev/null | grep -m1 -E '"id":2[,}]' >"$out"
cat "$out"
