import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, exec, checking, panes, spaces, props, settings, openOverlay, closeOverlay, focused, setShared, run, window } from "herdr";
import { BranchesPopup, WIDTH, HEIGHT, branchesState } from "./branches.js";

// 파일 수정은 알림이 없어 git 상태도 주기적으로 다시 읽는다.
const GIT_POLL_MS = 3000;
const POPUP_GAP = 6; // 브랜치 팝업과 푸터 위쪽 경계 사이 간격
const REOPEN_GUARD_MS = 400;
// repeat인 칩은 누르고 있으면 HOLD_MS 뒤부터 REPEAT_MS마다 키를 다시 보낸다.
const HOLD_MS = 400;
const REPEAT_MS = 60;
// 포커스된 터미널에 키 하나를 보내는 칩. keys는 keys.json 문법이다.
const KEY_CHIPS = [
  { keys: "tab", label: "Tab", glyph: "⇥" },
  { keys: "enter", label: "Enter", glyph: "⏎" },
  { keys: "backspace", label: "Backspace", glyph: "⌫", repeat: true },
  { keys: "escape", label: "Esc", glyph: "⎋" },
];
// 창이 최소화되거나 가려져 화면에 없으면 주기 작업을 건너뛴다. 다시 보이면 다음 주기에 이어서 읽는다.
const shown = () => window()?.visible !== false;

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

export default class WorkspaceStatus extends View {
  init(_props, cx) {
    // 브랜치 팝업도 같은 mod로 연다.
    if (props()?.view === "branches") {
      this.popup = new BranchesPopup(cx);
      return;
    }
    this.cwd = null;
    this.git = null;
    // branch: false면 브랜치 칩을 그리지 않고 git도 읽지 않는다.
    if (checking() || props()?.branch === false) return;
    cx.timer.every(GIT_POLL_MS, (cx) => { if (shown()) this.refreshGit(cx); });
  }

  close() {
    this.popup?.closed();
    this.stopHold();
  }

  startHold(keys, cx) {
    this.stopHold();
    const terminal = this.keyTarget;
    if (!terminal) return;
    this.hold = cx.timer.after(HOLD_MS, (cx) => {
      this.held = true;
      const send = () => run("terminal.send_key", { keys, terminal });
      send();
      this.hold = cx.timer.every(REPEAT_MS, send);
    });
  }

  stopHold() {
    this.hold?.cancel();
    this.hold = null;
  }

  // 원격 머신의 space는 이 컴퓨터에서 git을 돌릴 수 없으므로 표시하지 않는다.
  target() {
    if (spaces().find((s) => s.active)?.machine) return null;
    return panes().find((p) => p.focused)?.cwd ?? null;
  }

  refreshGit(cx) {
    const cwd = this.target();
    if (!cwd) {
      if (this.git) { this.git = null; this.cwd = null; cx.notify(); }
      return;
    }
    if (this.pending === cwd) return;
    this.pending = cwd;
    cx.spawn(async (cx) => {
      const git = await readGit(cwd);
      this.pending = null;
      if (cwd !== this.target()) return;
      this.cwd = cwd;
      if (JSON.stringify(git) !== JSON.stringify(this.git)) { this.git = git; cx.notify(); }
    });
  }

  toggleBranches() {
    if (this.wasOpen) return closeOverlay(this.wasOpen);
    if (Date.now() - branchesState.closedAt < REOPEN_GUARD_MS) return;
    this.openBranches();
  }

  // popup은 포인터에서 아래로 열리고 크기는 zoom만큼 커진다. 그래서 푸터 위쪽 경계 바로 위에 오도록 직접 위치를 준다.
  // 클릭 이벤트에는 위치가 없어 mouse down에서 받아 둔 위치를 쓴다.
  openBranches() {
    const z = Number(settings().zoom) || 1;
    const p = this.pressed;
    openOverlay({
      mod: "my-workspace-status",
      kind: "popup",
      frame: "none",
      width: WIDTH,
      height: HEIGHT,
      ...(p ? { at: { x: Math.max(8, p.x - 20), y: Math.max(8, p.top - POPUP_GAP - HEIGHT * z) } } : {}),
      props: { view: "branches", cwd: this.cwd },
    });
  }

  render(cx) {
    if (this.popup) return this.popup.render();
    const t = theme();
    // 포커스가 다른 폴더로 옮겨 가면 다음 주기를 기다리지 않고 바로 읽는다.
    if (!checking() && props()?.branch !== false && this.target() !== this.cwd) this.refreshGit(cx);
    const g = this.cwd ? this.git : null;
    // 칩을 누르면 포커스가 푸터로 옮겨 갈 수 있어, 누른 순간 포커스돼 있던 터미널에 보내고 포커스를 돌려준다.
    const keyChip = (k) => h_flex().id(`key-chip-${k.keys}`).h_full().px(6).gap(5).items_center().rounded(5).cursor_pointer()
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).active((s) => s.bg(t.selected))
      .on_mouse_down("left", (_e, cx) => {
        this.keyTarget = focused()?.terminal ?? null;
        this.held = false;
        if (k.repeat) this.startHold(k.keys, cx);
      })
      .on_click(() => {
        const terminal = this.keyTarget;
        // 길게 눌러 이미 보낸 뒤라면 뗄 때 한 번 더 보내지 않는다.
        if (!terminal || this.held) return;
        run("terminal.send_key", { keys: k.keys, terminal });
        run("pane.focus", { terminal });
      })
      // 누른 채 칩 밖으로 나가서 떼어도 반복을 멈추고 포커스를 돌려준다.
      .when(Boolean(k.repeat), (el) => el
        .on_window_mouse_up("left", () => {
          this.stopHold();
          if (this.held && this.keyTarget) run("pane.focus", { terminal: this.keyTarget });
        })
        // 창 밖에서 떼면 release 이벤트가 오지 않는다.
        .on_window_mouse_move((e) => { if (this.hold && e.pressed_button !== "left") this.stopHold(); }))
      .child(div().text_color(t.dim).child(k.glyph))
      .child(k.label);
    return h_flex().size_full().px(8).gap(14).items_center().bg(t.chrome).border_t(2).border_color(t.border).text_size(11.8)
      // 이름이 길면 키 칩보다 먼저 줄어든다. 줄이지 않으면 블록이 끝을 잘라 Esc가 안 보인다.
      .when(Boolean(g?.branch), el => el.child(h_flex().id("branch-chip").h_full().min_w(0).flex_shrink_1().px(6).gap(6).items_center().rounded(5).cursor_pointer()
        .text_color(t.muted).hover((s) => s.bg(t.hover))
        .on_mouse_down("left", (e) => {
          this.wasOpen = branchesState.open;
          this.pressed = { x: e.position.x, top: e.position.y - (e.local_position?.y ?? 0) };
        })
        .on_click(() => this.toggleBranches())
        .child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none())
        .child(div().min_w(0).truncate().child(g.branch))
        .when(g.ahead > 0, el => el.child(div().flex_none().text_color(t.ansi2).child(`↑${g.ahead}`)))
        .when(g.behind > 0, el => el.child(div().flex_none().text_color(t.ansi1).child(`↓${g.behind}`)))
        .when(g.changed > 0, el => el.child(div().flex_none().text_color(t.dim).child(`±${g.changed}`)))))
      .when(props()?.snippet !== false, el => el.child(h_flex().id("snippet-chip").h_full().flex_none().px(6).gap(6).items_center().rounded(5).cursor_pointer()
        .text_color(t.muted).hover((s) => s.bg(t.hover))
        // 목록 팝업은 snippet mod가 연다. 팝업 위치와 보낼 터미널은 누른 순간의 값으로 넘긴다.
        .on_mouse_down("left", (e) => {
          setShared("snippet.anchor", { x: e.position.x, top: e.position.y - (e.local_position?.y ?? 0), terminal: focused()?.terminal ?? null });
        })
        .on_click(() => run("snippet.toggle"))
        .child(svg("mods/snippet/snippet.svg").size(13))
        .child("Snippet")))
      .when(props()?.keys !== false, el => el.child(h_flex().h_full().flex_none().gap(2).items_center().children(KEY_CHIPS.map(keyChip))));
  }
}
