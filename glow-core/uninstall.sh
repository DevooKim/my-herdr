#!/bin/sh
# Stops the watcher, removes its LaunchAgent, and turns off any glow or toast still on screen.
# Built helpers and config.toml are left in place.
LABEL="local.herdr-glow-core"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
STATE="${TMPDIR:-/tmp}/herdr-glow-core"

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
rm -f "$PLIST"

for f in "$STATE/glow.pid" "$STATE/toast.pid"; do
  [ -f "$f" ] && kill "$(cat "$f")" 2>/dev/null
done
rm -rf "$STATE"

echo "removed $LABEL"
