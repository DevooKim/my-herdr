#!/bin/sh
# 사용법: ./upstream-diff.sh [mod 이름]
# clone한 mod는 Herdr 업데이트를 따라가지 않는다.
# mod.json의 cloned_from 버전과 설치된 Herdr 버전을 비교하고, 원본 mod와의 차이를 보여준다.
ROOT="$(cd "$(dirname "$0")" && pwd)"
HOME_DIR="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
ONLY="$1"
CURRENT="$(herdr-app --version 2>/dev/null | awk '{print $2}')"

for json in "$ROOT"/mods/*/mod.json; do
  dir="$(dirname "$json")"
  name="$(basename "$dir")"
  [ -n "$ONLY" ] && [ "$ONLY" != "$name" ] && continue
  origin="$(python3 -c 'import json,sys; c=json.load(open(sys.argv[1])).get("cloned_from") or {}; print(c.get("name",""), c.get("version",""))' "$json")"
  [ -z "$origin" ] || [ "$origin" = " " ] && continue
  from="${origin% *}"; version="${origin#* }"
  mark=""; [ "$version" != "$CURRENT" ] && mark="  <- Herdr $CURRENT"
  echo "=== $name (cloned from $from $version)$mark"
  [ -n "$ONLY" ] && diff -ru -x gpui-kit.d.ts -x jsconfig.json -x mod.json "$HOME_DIR/mods/$from" "$dir"
done
