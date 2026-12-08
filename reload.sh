#!/bin/sh
# Herdr는 symlink 너머의 파일 변경을 감지하지 못한다.
# 레포를 가리키는 링크의 시각을 갱신해 연결된 mod·layout·keys를 다시 읽게 한다.
ROOT="$(cd "$(dirname "$0")" && pwd)"
HOME_DIR="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"

for link in "$HOME_DIR"/mods/* "$HOME_DIR"/layouts/*.json "$HOME_DIR"/layouts/*.svg "$HOME_DIR/keys.json" "$HOME_DIR"/themes/*.json "$HOME_DIR/programs.json" "$HOME_DIR/program-icons" "$HOME_DIR/backgrounds"; do
  [ -L "$link" ] || continue
  case "$(readlink "$link")" in "$ROOT"/*) touch -h "$link" ;; esac
done
