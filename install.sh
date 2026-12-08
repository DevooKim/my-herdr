#!/bin/sh
# 사용법: ./install.sh work|personal [--glow]
# 레포의 mod·layout·keys.json을 Herdr 홈에 symlink로 연결한다.
# 이미 있는 실제 파일·폴더는 지우지 않고 백업 폴더로 옮긴다.
# --glow는 glow-core를 빌드하고 LaunchAgent로 다시 설치한다.
set -e

PROFILE="$1"
ROOT="$(cd "$(dirname "$0")" && pwd)"
HOME_DIR="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
BACKUP="$HOME_DIR.bak-$(date +%Y%m%d%H%M%S)"

if [ ! -f "$ROOT/layouts/$PROFILE.json" ]; then
  echo "usage: $0 <profile> [--glow]  (profiles: $(ls "$ROOT/layouts" | sed 's/\.json$//' | tr '\n' ' '))" >&2
  exit 1
fi

# 대상이 이미 레포를 가리키면 그대로 두고, 아니면 백업한 뒤 연결한다.
link() {
  src="$1"; dst="$2"
  if [ -L "$dst" ] && [ "$(readlink "$dst")" = "$src" ]; then return; fi
  if [ -e "$dst" ] || [ -L "$dst" ]; then
    mkdir -p "$BACKUP/$(dirname "${dst#$HOME_DIR/}")"
    mv "$dst" "$BACKUP/${dst#$HOME_DIR/}"
  fi
  ln -s "$src" "$dst"
  echo "linked ${dst#$HOME_DIR/}"
}

mkdir -p "$HOME_DIR/mods" "$HOME_DIR/layouts"

for dir in "$ROOT"/mods/*/; do
  name="$(basename "$dir")"
  link "$ROOT/mods/$name" "$HOME_DIR/mods/$name"
done

# 레포에서 지운 mod의 링크를 정리한다.
for dst in "$HOME_DIR"/mods/*; do
  [ -L "$dst" ] && [ ! -e "$dst" ] || continue
  case "$(readlink "$dst")" in "$ROOT"/*) rm "$dst"; echo "unlinked mods/$(basename "$dst")" ;; esac
done

# 모든 프로필의 layout과 썸네일을 연결한다. 처음 보이는 layout은 아래 layout.switch가 고른다.
for f in "$ROOT"/layouts/*.json "$ROOT"/layouts/*.svg; do
  [ -e "$f" ] || continue
  link "$f" "$HOME_DIR/layouts/$(basename "$f")"
done

link "$ROOT/keys.json" "$HOME_DIR/keys.json"

# layout이 배경 이미지를 Herdr 홈 기준 경로로 읽으므로 폴더째 연결한다.
link "$ROOT/backgrounds" "$HOME_DIR/backgrounds"

# 테마는 layout이 이름으로 고르므로 모든 프로필에 연결한다.
mkdir -p "$HOME_DIR/themes"
for f in "$ROOT"/themes/*.json; do
  [ -e "$f" ] || continue
  link "$f" "$HOME_DIR/themes/$(basename "$f")"
done

# 프로그램 이름·아이콘 덮어쓰기와 그 아이콘들(work 프로필 전용).
if [ "$PROFILE" = "work" ]; then
  link "$ROOT/programs.json" "$HOME_DIR/programs.json"
  link "$ROOT/program-icons" "$HOME_DIR/program-icons"
else
  for name in programs.json program-icons; do
    dst="$HOME_DIR/$name"
    if [ -L "$dst" ] && [ "$(readlink "$dst")" = "$ROOT/$name" ]; then
      rm "$dst"
      echo "unlinked $name"
    fi
  done
fi

if command -v herdr-app >/dev/null 2>&1; then
  for dir in "$ROOT"/mods/*/; do
    herdr-app check "$HOME_DIR/mods/$(basename "$dir")" >/dev/null 2>&1 \
      || echo "check failed: $(basename "$dir") (herdr-app check $HOME_DIR/mods/$(basename "$dir"))" >&2
  done
  herdr-app do layout.switch --name "$PROFILE" >/dev/null 2>&1 || true
fi

"$ROOT/reload.sh"

if [ "$2" = "--glow" ]; then
  # 설정 창은 config.toml을 원자적으로 다시 쓰므로 파일이 아니라 폴더를 연결한다.
  GLOW_CONFIG="$HOME/.config/herdr/plugins/config/devookim.herdr-glow"
  mkdir -p "$(dirname "$GLOW_CONFIG")"
  if [ -L "$GLOW_CONFIG" ] && [ "$(readlink "$GLOW_CONFIG")" = "$ROOT/glow-core/config" ]; then :; else
    if [ -e "$GLOW_CONFIG" ]; then mkdir -p "$BACKUP"; mv "$GLOW_CONFIG" "$BACKUP/devookim.herdr-glow"; fi
    ln -s "$ROOT/glow-core/config" "$GLOW_CONFIG"
    echo "linked $GLOW_CONFIG"
  fi
  sh "$ROOT/glow-core/install.sh"
fi

[ -d "$BACKUP" ] && echo "backup: $BACKUP"
echo "done: $PROFILE"
