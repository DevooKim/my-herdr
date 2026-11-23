# my-herdr

업무 PC와 개인 PC가 같이 쓰는 Herdr mod·layout·키 설정.

```sh
./install.sh work            # 업무 PC
./install.sh personal        # 개인 PC (layouts/personal.json 필요)
./install.sh work --glow     # glow-core LaunchAgent도 이 레포 위치로 설치
./upstream-diff.sh           # clone한 mod의 기준 버전과 현재 Herdr 버전 비교
./upstream-diff.sh my-files  # 원본 mod와의 차이
```

- `mods/`: 모든 PC 공용. mod마다 `~/.config/herdr-app/mods/<name>`에 symlink로 연결한다.
- `layouts/<profile>.json`: PC별 화면 구성. 선택한 프로필 하나만 연결한다.
- `keys.json`: 공용 키는 `global`, 프로필 전용 키는 `layout:<profile>` 섹션에 둔다.
- `glow-core/`: 에이전트 상태를 화면 테두리와 토스트로 알리는 LaunchAgent.

Herdr 기본 mod·layout은 시작할 때마다 덮어써지므로 `mods/` 폴더를 통째로 연결하지 않는다.
