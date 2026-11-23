#!/bin/sh
# 가장 최근 Codex 세션 로그에서 rate_limits가 들어 있는 마지막 줄을 출력한다.
set -u
codex="${CODEX_HOME:-$HOME/.codex}"

recent() {
  db=$(ls -t "$codex"/state_*.sqlite 2>/dev/null | head -1)
  if [ -n "$db" ] && command -v sqlite3 >/dev/null 2>&1; then
    sqlite3 -readonly "$db" "select rollout_path from threads order by updated_at desc limit 5" 2>/dev/null && return
  fi
  ls -t "$codex"/sessions/*/*/*/*.jsonl 2>/dev/null | head -5
}

recent | while IFS= read -r f; do
  [ -f "$f" ] || continue
  line=$(tail -c 4000000 "$f" | grep '"rate_limits":{' | tail -1)
  if [ -n "$line" ]; then
    printf '%s\n' "$line"
    break
  fi
done
