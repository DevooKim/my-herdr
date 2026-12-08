// 푸터의 git 브랜치 칩. 포커스된 터미널 폴더의 브랜치와 ahead·behind·변경 수를 보여 준다.
// 누르면 my-workspace-status의 브랜치 팝업을 연다.

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { exec, panes, spaces, shared, openOverlay, closeOverlay, settings } from "herdr";

// 파일 수정은 알림이 없어 git 상태를 주기적으로 다시 읽는다.
export const BRANCH_POLL_MS = 3000;
// my-workspace-status/branches.js의 크기와 같아야 팝업이 칩 바로 위에 놓인다.
const POPUP_WIDTH = 360;
const POPUP_HEIGHT = 380;
const POPUP_GAP = 6;
const REOPEN_GUARD_MS = 400;
// 브랜치 팝업은 다른 mod라서 열림 상태를 shared로 받는다. branches.js가 이 키에 { open, closedAt }을 쓴다.
const POPUP_KEY = "branches.popup";

// 원격 머신의 space는 이 컴퓨터에서 git을 돌릴 수 없으므로 표시하지 않는다.
function target() {
  if (spaces().find((s) => s.active)?.machine) return null;
  return panes().find((p) => p.focused)?.cwd ?? null;
}

// 저장소가 아니거나 git이 실패하면 null.
async function readGit(cwd) {
  const r = await exec("git", ["status", "--porcelain=v2", "--branch"], { cwd, timeout: 3000 }).catch(() => null);
  if (!r || r.code !== 0) return null;
  const git = { branch: null, ahead: 0, behind: 0, changed: 0 };
  for (const line of r.stdout.split("\n")) {
    if (line.startsWith("# branch.head ")) git.branch = line.slice(14);
    else if (line.startsWith("# branch.ab ")) {
      const [a, b] = line.slice(12).split(" ");
      git.ahead = Number(a.slice(1)); git.behind = Number(b.slice(1));
    } else if (line && !line.startsWith("#")) git.changed++;
  }
  return git;
}

// View 하나가 하나씩 만들어 쓴다. refresh는 포커스가 다른 폴더로 옮겨 가면 render에서도 부른다.
export class BranchChip {
  constructor() {
    this.cwd = null;
    this.git = null;
    this.pending = null;
  }

  refresh(cx) {
    const cwd = target();
    if (!cwd) {
      if (this.git) { this.git = null; this.cwd = null; cx.notify(); }
      return;
    }
    if (this.pending === cwd) return;
    this.pending = cwd;
    cx.spawn(async (cx) => {
      const git = await readGit(cwd);
      this.pending = null;
      if (cwd !== target()) return;
      this.cwd = cwd;
      if (JSON.stringify(git) !== JSON.stringify(this.git)) { this.git = git; cx.notify(); }
    });
  }

  stale() {
    return target() !== this.cwd;
  }

  toggle() {
    if (this.wasOpen) return closeOverlay(this.wasOpen);
    if (Date.now() - (shared(POPUP_KEY)?.closedAt ?? 0) < REOPEN_GUARD_MS) return;
    // popup은 포인터에서 아래로 열리고 크기는 zoom만큼 커진다. 그래서 푸터 위쪽 경계 바로 위에 오도록 직접 위치를 준다.
    const z = Number(settings().zoom) || 1;
    const p = this.pressed;
    openOverlay({
      mod: "my-workspace-status",
      kind: "popup",
      frame: "none",
      width: POPUP_WIDTH,
      height: POPUP_HEIGHT,
      ...(p ? { at: { x: Math.max(8, p.x - POPUP_WIDTH * z + 40), y: Math.max(8, p.top - POPUP_GAP - POPUP_HEIGHT * z) } } : {}),
      props: { view: "branches", cwd: this.cwd },
    });
  }

  render(t) {
    const g = this.cwd ? this.git : null;
    if (!g?.branch) return null;
    return h_flex().id("branch-chip").h_full().px(6).gap(6).flex_none().items_center().rounded(5).cursor_pointer()
      .text_color(t.muted).hover((s) => s.bg(t.hover))
      // 클릭 이벤트에는 위치가 없어 mouse down에서 받아 둔다.
      .on_mouse_down("left", (e) => {
        this.wasOpen = shared(POPUP_KEY)?.open ?? null;
        this.pressed = { x: e.position.x, top: e.position.y - (e.local_position?.y ?? 0) };
      })
      .on_click(() => this.toggle())
      .child(svg("mods/workspace-chrome/branch.svg").size(13))
      .child(g.branch)
      .when(g.ahead > 0, (el) => el.child(div().text_color(t.ansi2).child(`↑${g.ahead}`)))
      .when(g.behind > 0, (el) => el.child(div().text_color(t.ansi1).child(`↓${g.behind}`)))
      .when(g.changed > 0, (el) => el.child(div().text_color(t.dim).child(`±${g.changed}`)));
  }
}
