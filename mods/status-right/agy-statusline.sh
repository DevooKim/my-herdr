#!/bin/sh
# Antigravity CLI(/statusline)가 stdin으로 넘긴 상태 JSON을 Herdr data 폴더에 저장한다.
# 설정: agy 안에서 `/statusline ~/.config/herdr-app/mods/status-right/agy-statusline.sh`
set -u
HOME_DIR="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
OUT="$HOME_DIR/data/agy-statusline.json"
mkdir -p "$(dirname "$OUT")"

python3 -c '
import json, os, sys, time
raw = sys.stdin.read().strip()
if not raw:
    sys.exit(0)
try:
    data = json.loads(raw)
except Exception:
    sys.exit(0)
if isinstance(data, dict):
    data["saved_at"] = int(time.time() * 1000)
out = sys.argv[1]
tmp = f"{out}.tmp.{os.getpid()}"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False)
os.replace(tmp, out)

parts = []
model = data.get("model")
if isinstance(model, dict):
    name = model.get("display_name") or model.get("id")
    if name:
        parts.append(str(name))
elif isinstance(model, str) and model:
    parts.append(model)
quota = data.get("quota")
if isinstance(quota, dict):
    for key, label in (("gemini-5h", "5h"), ("gemini-weekly", "1w")):
        b = quota.get(key)
        if isinstance(b, dict) and not b.get("disabled") and isinstance(b.get("remaining_fraction"), (int, float)):
            used = round((1 - b["remaining_fraction"]) * 100)
            parts.append(f"{label} {used}%")
if parts:
    print(" · ".join(parts))
' "$OUT"
