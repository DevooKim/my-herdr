# my-herdr

## 팝업·dialog·토스트 규칙

mod가 여는 overlay(`kind: "popup"`·`"dialog"`)와 토스트(`mods/my-toast`)는 모두 같은 테두리를 쓴다.

- 테두리는 선택된 pane의 테두리와 같다. 색은 `accent`이고, 굵기는 지금 layout의 tab 블록 `pane.focus.width`를 읽어 정한다(work 1px, personal 2px). mod는 서로의 파일을 import할 수 없으므로 각 mod가 `focusWidth()`를 자기 파일에 둔다. pane `focus`의 색을 바꾸면 이 규칙을 따르는 mod도 함께 바꾼다.
- Herdr 기본 frame은 테두리 색을 바꿀 수 없다. 그래서 `frame: "none"`으로 열고 mod 루트가 직접 그린다. `openOverlay`로 여는 곳은 그 인자에, `mod.open`으로 여는 mod는 `mod.json`의 `overlay`에 넣는다.
  ```js
  .bg(t.popover).rounded(8).border(focusWidth()).border_color(t.accent).shadow_lg().overflow_hidden()
  ```
  radius는 popup 8, dialog 12를 쓴다. mod 없이 `layout`으로 여는 overlay는 루트 block에 `border: { width: focusWidth(), color: "accent" }`, `radius`, `background`, `shadow`를 준다.
- 푸터 칩에서 여는 popup은 열린 상태에서 칩을 다시 누르면 닫힌다. 칩을 누르면 Herdr가 popup을 바깥 클릭으로 먼저 닫을 수 있다. 그래서 칩의 mouse down에서 열림 여부를 기억하고, popup이 닫힌 시각을 남겨 같은 누름으로 다시 열리지 않게 한다. 구현은 `mods/my-workspace-status/branches.js`의 `branchesState`를 따른다.
- Herdr 기본 mod(`menu`·`new-menu`·`worktree`·`machine-add`)가 여는 overlay에는 이 규칙이 적용되지 않는다. 적용하려면 `mod.clone`으로 복제해 레포의 `mods/`로 옮긴다.
