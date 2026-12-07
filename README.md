# my-herdr

업무 PC와 개인 PC가 같이 쓰는 Herdr mod·layout·키 설정.

```sh
./install.sh work            # 업무 PC
./install.sh personal        # 개인 PC (layouts/personal.json 필요)
./install.sh work --glow     # glow-core LaunchAgent도 이 레포 위치로 설치
./reload.sh                  # 레포 파일을 고쳤거나 git pull 한 뒤 Herdr에 다시 읽히기
./upstream-diff.sh           # clone한 mod의 기준 버전과 현재 Herdr 버전 비교
./upstream-diff.sh my-files  # 원본 mod와의 차이
```

- `mods/`: 모든 PC 공용. mod마다 `~/.config/herdr-app/mods/<name>`에 symlink로 연결한다.
- `layouts/<profile>.json`: PC별 화면 구성. 모두 연결하고, 설치할 때 고른 프로필을 화면에 띄운다. 같은 이름의 `.svg`는 Settings에 보이는 썸네일이다.
- `keys.json`: 공용 키는 `global`, 프로필 전용 키는 `layout:<profile>` 섹션에 둔다.
- `programs.json`·`program-icons/`: 프로그램 이름·아이콘 덮어쓰기(예: Claude Code 아이콘). 홈의 같은 이름으로 연결한다.
- `glow-core/`: 에이전트 상태를 화면 테두리와 토스트로 알리는 LaunchAgent. 설정은 `glow-core/config/config.toml`.

Herdr 기본 mod·layout은 시작할 때마다 덮어써지므로 `mods/` 폴더를 통째로 연결하지 않는다.

Herdr는 symlink 너머의 파일 변경을 감지하지 못한다. 레포에서 고치거나 `git pull` 한 뒤에는 `./reload.sh`를 실행한다.

`ctrl-alt-shift-escape`(Herdr 비상 초기화)는 `keys.json`과 보던 layout을 `*.reset-<시각>`으로 옮긴다.
그 뒤에는 `./install.sh <profile>`로 다시 연결한다.
