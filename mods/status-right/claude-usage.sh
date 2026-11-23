#!/bin/sh
# Claude Code의 로그인으로 Anthropic usage API를 불러 응답 JSON을 출력한다. 실패하면 아무것도 출력하지 않는다.
# 토큰은 명령줄(ps에 보임)이 아니라 curl의 stdin으로만 넘기고 출력하거나 저장하지 않는다.
set -u
creds=""
if command -v security >/dev/null 2>&1; then
  # 같은 서비스 이름의 오래된 항목(계정 unknown)이 남아 있을 수 있어 현재 사용자 계정 항목을 먼저 읽는다.
  creds=$(security find-generic-password -s "Claude Code-credentials" -a "$(id -un)" -w 2>/dev/null)
  [ -n "$creds" ] || creds=$(security find-generic-password -s "Claude Code-credentials" -w 2>/dev/null)
fi
[ -n "$creds" ] || creds=$(cat "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/.credentials.json" 2>/dev/null)
token=$(printf '%s' "$creds" | tr -d '\n' | sed -n 's/.*"claudeAiOauth"[^{]*{[^}]*"accessToken"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')
[ -n "$token" ] || exit 0
printf 'header = "Authorization: Bearer %s"\n' "$token" |
  curl -sS --fail --max-time 15 -K - \
    -H "anthropic-beta: oauth-2025-04-20" -H "User-Agent: claude-code" \
    https://api.anthropic.com/api/oauth/usage
