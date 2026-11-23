#!/bin/sh
# Gemini CLI가 설치돼 있으면 그 node로 gemini-usage.mjs를 실행한다.
# 번들 경로를 넘겨 OAuth client 정보를 설치본에서 읽게 한다.
set -u
bin=$(command -v gemini) || exit 0
main=$(readlink -f "$bin")
node=$(head -1 "$main" | sed -n 's/^#!\(.*node\)$/\1/p')
[ -x "$node" ] || node=$(command -v node) || exit 0
exec "$node" "$(dirname "$0")/gemini-usage.mjs" "$(dirname "$main")"
