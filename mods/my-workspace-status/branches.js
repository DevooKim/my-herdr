// 브랜치 칩을 누르면 뜨는 로컬 브랜치 팝업. 입력으로 거르고 ↑/↓·Enter나 클릭으로 checkout 한다.
// Sync 버튼은 현재 브랜치를 upstream에서 pull 한 뒤 push 한다.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { theme, exec, props, closeOverlay, notify, layout, setShared } from "herdr";


// 팝업 테두리 굵기는 지금 layout에서 선택된 pane의 강조 테두리(pane focus) 굵기를 따른다.
function focusWidth() {
  const style = (n) => n && (n.content?.pane ?? (n.children ?? []).map(style).find(Boolean));
  return style(layout())?.focus?.width ?? 2;
}

export const WIDTH = 360;
export const HEIGHT = 380;
const SYNC_TIMEOUT_MS = 60_000;

async function readBranches(cwd) {
  const r = await exec("git", ["for-each-ref", "refs/heads", "--sort=-committerdate", "--format=%(HEAD)%09%(refname:short)%09%(committerdate:relative)"], { cwd, timeout: 5000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || "브랜치를 읽지 못했습니다.");
  return r.stdout.split("\n").filter(Boolean).map((line) => {
    const [head, name, when] = line.split("\t");
    return { name, when, current: head === "*" };
  });
}

// 푸터 copy와 팝업 copy는 이 모듈을 함께 쓴다. 브랜치 칩을 다시 눌렀을 때 팝업을 닫는 데 쓴다.
// 다른 mod(status-right)의 브랜치 칩도 이 팝업을 열므로 같은 값을 shared의 "branches.popup"에도 쓴다.
// 칩 밖을 누른 것으로 보고 Herdr가 팝업을 먼저 닫을 수 있어, 닫힌 시각도 남겨 같은 누름으로 다시 열리지 않게 한다.
export const branchesState = { open: null, closedAt: 0 };

// my-workspace-status의 View가 props().view === "branches"일 때 이 객체에 init 이후를 맡긴다.
export class BranchesPopup {
  constructor(cx) {
    this.cwd = props().cwd;
    branchesState.open = props().overlay;
    setShared("branches.popup", { ...branchesState });
    this.branches = null;
    this.error = null;
    this.busy = null;
    this.syncing = false;
    this.at = 0;
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "브랜치 검색" });
    this.input.on("change", (_e, cx) => { this.at = 0; this.scroll.scroll_to_item(0); cx.notify(); });
    this.input.on("submit", (_e, cx) => this.checkout(this.rows()[this.at], cx));
    this.input.focus();
    this.load(cx);
  }

  load(cx) {
    cx.spawn(async (cx) => {
      try {
        this.branches = await readBranches(this.cwd);
      } catch (e) {
        this.error = String(e.message ?? e);
      }
      cx.notify();
    });
  }

  // 로컬과 upstream이 갈라져 있으면 merge나 rebase를 대신 고르지 않고 pull에서 멈춘다.
  sync(cx) {
    if (this.syncing || this.busy) return;
    this.syncing = true;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      const git = (args) => exec("git", args, { cwd: this.cwd, timeout: SYNC_TIMEOUT_MS }).catch((e) => ({ code: 1, stdout: "", stderr: String(e.message ?? e) }));
      let failed = null;
      for (const [step, args] of [["pull", ["pull", "--ff-only"]], ["push", ["push"]]]) {
        const r = await git(args);
        if (r.code === 0) continue;
        failed = `${step} 실패\n${(r.stderr || r.stdout).trim() || `code ${r.code}`}`;
        break;
      }
      this.syncing = false;
      if (failed) this.error = failed;
      else notify({ title: "브랜치를 동기화했습니다.", level: "info", timeout: 3000 });
      this.load(cx);
      cx.notify();
    });
  }

  rows() {
    const words = this.input.value().toLowerCase().split(/\s+/).filter(Boolean);
    return (this.branches ?? []).filter((b) => words.every((w) => b.name.toLowerCase().includes(w)));
  }

  close() {
    closeOverlay(props().overlay);
  }

  closed() {
    if (branchesState.open === props().overlay) branchesState.open = null;
    branchesState.closedAt = Date.now();
    setShared("branches.popup", { ...branchesState });
  }

  checkout(b, cx) {
    if (!b || this.busy || this.syncing) return;
    if (b.current) return this.close();
    this.busy = b.name;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec("git", ["checkout", b.name], { cwd: this.cwd, timeout: 30_000 }).catch((e) => ({ code: 1, stderr: String(e.message ?? e) }));
      this.busy = null;
      if (r.code === 0) {
        notify({ title: `${b.name} 브랜치로 checkout 했습니다.`, level: "info", timeout: 3000 });
        return this.close();
      }
      // checkout을 막은 변경 파일 목록처럼 여러 줄 메시지가 오므로 그대로 보여 준다.
      this.error = (r.stderr || r.stdout).trim() || `checkout 실패 (code ${r.code})`;
      cx.notify();
    });
  }

  move(by, n) {
    if (!n) return;
    this.at = (this.at + by + n) % n;
    this.scroll.scroll_to_item(this.at);
  }

  render() {
    const t = theme();
    const rows = this.rows();
    this.at = Math.min(this.at, Math.max(0, rows.length - 1));
    const row = (b, i) => h_flex().id(`br-${b.name}`).px(10).h(30).flex_none().gap(8).items_center().rounded(6).cursor_pointer()
      .when(i === this.at, (el) => el.bg(t.hover))
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.checkout(b, cx))
      .child(div().w(10).flex_none().text_color(t.accent).child(b.current ? "●" : ""))
      .child(div().flex_1().truncate().text_color(b.current ? t.foreground : t.muted).when(b.current, (d) => d.font_semibold()).child(b.name))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(this.busy === b.name ? "checkout 중…" : b.when));
    const empty = (text, color) => div().px(10).py(8).text_color(color ?? t.dim).child(text);
    return v_flex().id("branches").track_focus(this.handle).w_full().h(HEIGHT).p(10).gap(8).rounded(8).border(focusWidth()).border_color(t.accent).shadow_lg().overflow_hidden().bg(t.popover).text_size(12.5)
      .on_key_down((e, cx) => {
        if (e.key === "escape") return this.close();
        if (e.key === "down") this.move(1, rows.length);
        else if (e.key === "up") this.move(-1, rows.length);
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().flex_none().gap(6).items_center()
        .child(Input.new(this.input).h(30).px(8).flex_1().min_w(0).rounded(6).border_1().border_color(t.input).bg(t.background).text_color(t.foreground))
        .child(h_flex().id("branch-sync").h(30).px(10).gap(6).flex_none().items_center().rounded(6).border_1().border_color(t.border)
          .text_color(this.syncing ? t.dim : t.muted)
          .when(!this.syncing, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => this.sync(cx)))
          .when(this.syncing, (el) => el.child(svg("mods/my-workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(1200)))
          .child(this.syncing ? "Sync 중…" : "Sync")))
      .when(Boolean(this.error), (el) => el.child(div().flex_none().max_h(120).overflow_y_scrollbar().px(10).py(6).rounded(6).bg(t.surface).text_size(11.5).text_color(t.blocked).child(this.error)))
      .child(v_flex().id("branch-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        .when(this.branches === null && !this.error, (el) => el.child(empty("브랜치 읽는 중…")))
        .when(this.branches !== null && !rows.length, (el) => el.child(empty("일치하는 브랜치가 없습니다.")))
        .children(rows.map(row)));
  }
}
