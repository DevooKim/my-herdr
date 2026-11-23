#!/bin/sh
# Drives the glow and toast helpers from herdr-core terminal statuses.
#   glowctl.sh set STATUS ADDR TITLE      ADDR entered STATUS (blocked, done, working, idle)
#   glowctl.sh seed STATUS ADDR           record STATUS without a pulse or toast
#   glowctl.sh clear ADDR                 ADDR left every tracked status, or is gone
#   glowctl.sh reset                      forget every terminal without touching the glow
#   glowctl.sh dismiss                    clear everything and turn the glow off
#   glowctl.sh demo STATUS                preview STATUS's pulse and toast with the current config
# Every command except dismiss and demo ends by starting or stopping the idle glow.
#
# What each status does comes from config.toml, one section per status:
#   pulse = SEC    pulse length when a terminal enters the status (0 = no glow)
#   idle = SEC     while the status lasts, glow again after this much user idle time (0 = never)
#   toast = true | false
#   color = RRGGBB
#   [glow] width = PT, screen = active | all   which displays glow (active = the one under the mouse)
#   [toast] duration = SEC, click = true | false   how long the toast stays; click it to focus the agent
# When several statuses want to come back on idle, the first in $PRIORITY wins.
DIR="$(cd "$(dirname "$0")" && pwd)"
STATE="${TMPDIR:-/tmp}/herdr-glow-core"
PANES="$STATE/terminals"
mkdir -p "$PANES"
PATH="$PATH:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin"
CONFIG="${HERDR_GLOW_CONFIG_DIR:-$HOME/.config/herdr/plugins/config/devookim.herdr-glow}/config.toml"
PRIORITY="blocked done working idle"

# cfg SECTION KEY DEFAULT: reads a flat `key = value` from a [section] of config.toml.
cfg() {
  v=""
  [ -f "$CONFIG" ] && v="$(awk -v s="[$1]" -v k="$2" '
    { sub(/[ \t]*#.*/, ""); gsub(/^[ \t]+|[ \t]+$/, "") }
    /^\[/ { in_s = ($0 == s); next }
    in_s && index($0, "=") {
      key = substr($0, 1, index($0, "=") - 1); gsub(/[ \t]+$/, "", key)
      if (key != k) next
      val = substr($0, index($0, "=") + 1); gsub(/^[ \t]+|"/, "", val)
      print val; exit
    }' "$CONFIG")"
  printf '%s' "${v:-$3}"
}

# Built-in defaults per status; config.toml overrides any of them.
pulse_of() { case "$1" in blocked|done) d=5.6 ;; *) d=0 ;; esac; cfg "$1" pulse "$d"; }
idle_of() { case "$1" in blocked) d=30 ;; *) d=0 ;; esac; cfg "$1" idle "$d"; }
toast_of() { case "$1" in blocked|done) d=true ;; *) d=false ;; esac; cfg "$1" toast "$d"; }
color_of() { case "$1" in blocked) d=FF8A1F ;; done) d=34C759 ;; working) d=0A84FF ;; *) d=8E8E93 ;; esac; cfg "$1" color "$d"; }
verb_of() { case "$1" in blocked) echo "needs your input" ;; done) echo "is done" ;; *) echo "is $1" ;; esac; }
is_zero() { awk -v n="$1" 'BEGIN { exit !(n + 0 <= 0) }'; }
is_status() { case " $PRIORITY " in *" $1 "*) return 0 ;; esac; return 1; }
WIDTH="$(cfg glow width 60)"
SCREEN="$(cfg glow screen active)"
TOAST_DURATION="$(cfg toast duration 4)"
TOAST_CLICK="$(cfg toast click true)"

glow_alive() { [ -f "$STATE/glow.pid" ] && kill -0 "$(cat "$STATE/glow.pid")" 2>/dev/null; }
glow_stop() {
  glow_alive && kill "$(cat "$STATE/glow.pid")" 2>/dev/null
  rm -f "$STATE/glow.pid" "$STATE/glow.status"
}
toast_stop() { [ -f "$STATE/toast.pid" ] && kill "$(cat "$STATE/toast.pid")" 2>/dev/null; }
toast_show() {
  toast_stop
  "$DIR/toast" "$@" >/dev/null 2>&1 &
  echo $! > "$STATE/toast.pid"
}
key_of() { printf '%s' "$1" | tr -c 'A-Za-z0-9_-' '_'; }

case "$1" in
  dismiss)
    rm -f "$PANES"/*
    glow_stop
    toast_show --title "Herdr Glow" --subtitle "dismissed" --color 8E8E93 --duration 2
    exit 0 ;;
  demo)
    S="$2"
    is_status "$S" || { echo "usage: $0 demo blocked|done|working|idle" >&2; exit 1; }
    COLOR="$(color_of "$S")"
    PULSE="$(pulse_of "$S")"
    if is_zero "$PULSE" && [ "$(toast_of "$S")" != true ]; then
      # Nothing configured for this status; say so instead of silently doing nothing.
      toast_show --title "Herdr Glow · $S" --subtitle "no glow, no toast" --color "$COLOR" --duration 2
      exit 0
    fi
    is_zero "$PULSE" || "$DIR/glow" --color "$COLOR" --width "$WIDTH" --screen "$SCREEN" --duration "$PULSE" >/dev/null 2>&1 &
    [ "$(toast_of "$S")" = true ] && toast_show --title "Demo · Agent" --subtitle "$(verb_of "$S")" --color "$COLOR" --duration "$TOAST_DURATION"
    exit 0 ;;
  set|seed)
    S="$2"; ADDR="$3"; TITLE="$4"
    [ -n "$ADDR" ] && is_status "$S" || { echo "usage: $0 $1 STATUS ADDR [TITLE]" >&2; exit 1; }
    KEY="$(key_of "$ADDR")"
    OLD=""
    [ -f "$PANES/$KEY" ] && read -r OLD _ < "$PANES/$KEY"
    echo "$S $ADDR" > "$PANES/$KEY"
    # Pulse and toast only when a terminal newly enters the status.
    if [ "$1" = set ] && [ "$S" != "$OLD" ]; then
      COLOR="$(color_of "$S")"
      # Statuses with idle > 0 get their pulse from the idle glow's intro below.
      if ! is_zero "$(pulse_of "$S")" && is_zero "$(idle_of "$S")" && ! glow_alive; then
        "$DIR/glow" --color "$COLOR" --width "$WIDTH" --screen "$SCREEN" --duration "$(pulse_of "$S")" >/dev/null 2>&1 &
      fi
      if [ "$(toast_of "$S")" = true ]; then
        toast_show --title "${TITLE:-Agent}" --subtitle "$(verb_of "$S")" --color "$COLOR" \
          --duration "$TOAST_DURATION" --terminal "$ADDR" --click "$TOAST_CLICK"
      fi
    fi ;;
  clear)
    [ -n "$2" ] || { echo "usage: $0 clear ADDR" >&2; exit 1; }
    rm -f "$PANES/$(key_of "$2")" ;;
  reset)
    rm -f "$PANES"/* ;;
  *)
    echo "usage: $0 set|seed|clear|reset|dismiss|demo ..." >&2
    exit 1 ;;
esac

# The idle glow follows the highest-priority status that has idle > 0 and a live terminal.
WANT=""
for S in $PRIORITY; do
  is_zero "$(idle_of "$S")" && continue
  if grep -qs "^$S " "$PANES"/*; then WANT="$S"; break; fi
done

if [ -z "$WANT" ]; then
  glow_stop
elif ! glow_alive || [ "$(cat "$STATE/glow.status" 2>/dev/null)" != "$WANT" ]; then
  glow_stop
  PULSE="$(pulse_of "$WANT")"
  is_zero "$PULSE" && PULSE=0
  "$DIR/glow" --color "$(color_of "$WANT")" --width "$WIDTH" --screen "$SCREEN" --watch --idle "$(idle_of "$WANT")" --intro "$PULSE" >/dev/null 2>&1 &
  echo $! > "$STATE/glow.pid"
  echo "$WANT" > "$STATE/glow.status"
fi
