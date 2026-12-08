// 탭·pane을 닫기 전에 묻는다. 레이아웃의 크기 0 블록으로 떠 있다가 단축키(close-guard.tab, close-guard.pane)를
// 받아 포커스된 탭·pane의 확인창을 연다. ×버튼은 openCloseGuard와 같은 모양으로 이 mod를 대화상자로 직접 연다.
// 대화상자 props: { kind: "tab" | "pane", id }. 하위 에이전트가 있으면 닫기 대신 park도 고를 수 있다.
// 모양은 기본 confirm mod(스페이스 닫기 확인창)와 같게 둔다.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, openOverlay, theme, focused, panes, spaces, terminals, nextCommand, checking, layout } from "herdr";




// 팝업 테두리 굵기는 지금 layout에서 선택된 pane의 강조 테두리(pane focus) 굵기를 따른다.
function focusWidth() {
  const style = (n) => n && (n.content?.pane ?? (n.children ?? []).map(style).find(Boolean));
  return style(layout())?.focus?.width ?? 2;
}

export const DIALOG = { kind: "dialog", frame: "none", width: 440, height: 190 };

function open(kind, id) {
  openOverlay({ mod: "close-guard", ...DIALOG, props: { kind, id } });
}

function terminalName(x, pane) {
  return x?.name || pane?.program?.name || pane?.title || x?.address || "terminal";
}

// 대상 탭·pane의 터미널들과, 그중 다른 터미널이 띄운 하위 에이전트.
function target(kind, id) {
  const all = terminals();
  const ps = panes().filter((p) => p.terminal && (kind === "tab" ? p.tab === id : p.pane === id));
  const items = ps.map((p) => {
    const x = all.find((k) => k.address === p.terminal);
    return { pane: p.pane, terminal: p.terminal, name: terminalName(x, p), sub: Boolean(x?.parent) };
  });
  return { items, subs: items.filter((i) => i.sub) };
}

export default class CloseGuard extends View {
  init(_props, cx) {
    this.overlay = props()?.overlay ?? null;
    if (this.overlay) {
      this.handle = cx.focus_handle();
      this.handle.focus();
      return;
    }
    if (checking()) return;
    cx.spawn(async () => {
      for (;;) {
        const c = await nextCommand();
        const f = focused();
        if (c === "tab") {
          if (f?.tab) open("tab", f.tab);
          else run("tab.close");
        } else if (c === "pane") {
          // peek처럼 겹쳐 뜬 창의 터미널이 키보드를 잡고 있으면 pane이 null이다. 이때 pane.close는
          // 창 아래의 pane을 닫으므로, 대신 맨 위 창을 닫는다.
          if (f?.pane) open("pane", f.pane);
          else run("overlay.close");
        }
      }
    });
  }

  done() {
    closeOverlay(this.overlay);
  }

  // View.close는 Herdr가 뷰를 내릴 때 부르는 이름이라 쓰지 않는다.
  closeTarget() {
    const { kind, id } = props();
    this.done();
    if (kind === "tab") run("tab.close", { id });
    else run("pane.close", { pane: id });
  }

  // 하위 에이전트는 백그라운드로 돌려보내고, 탭이면 나머지 pane만 닫는다.
  park() {
    const { kind, id } = props();
    const { items } = target(kind, id);
    this.done();
    for (const i of items) {
      if (i.sub) run("terminal.park", { terminal: i.terminal });
      else run("pane.close", { pane: i.pane });
    }
  }

  render() {
    if (!this.overlay) return div();
    const t = theme();
    const { kind, id } = props() ?? {};
    const { items, subs } = target(kind, id);
    const tab = kind === "tab" ? spaces().flatMap((s) => s.tabs ?? []).find((x) => x.id === id) : null;
    const names = (list) => list.map((i) => i.name).join(", ");
    const title = kind === "tab" ? "Close tab?" : "Close pane?";
    const ends = kind === "tab"
      ? `"${tab?.name ?? ""}" and its ${items.length === 1 ? "terminal" : `${items.length} terminals`} (${names(items)}) end.`
      : `${names(items) || "This pane"} ends.`;
    const detail = subs.length ? `${ends} Park keeps ${names(subs)} running in the background.` : ends;
    const button = (bid, label, hint, bg, fg, onClick) =>
      h_flex().id(bid).h(32).px(14).gap(8).items_center().rounded(8).border_1().border_color(bid === "close" ? bg : t.input).bg(bg).text_color(fg).cursor_pointer().hover((s) => s.opacity(0.88)).on_click(onClick)
        .child(label)
        .child(div().text_size(11).opacity(0.6).child(hint));
    return v_flex()
      .id("close-guard")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.keystroke === "enter") this.closeTarget();
        else if (e.keystroke === "escape") this.done();
        else if (e.keystroke === "p" && target(kind, id).subs.length) this.park();
        else return;
        cx.stop_propagation();
      })
      .size_full()
      .min_h(0)
      .p(18)
      .gap(12)
      .rounded(12)
      .border(focusWidth())
      .border_color(t.accent)
      .shadow_lg()
      .overflow_hidden()
      .bg(t.popover)
      .text_size(13)
      .child(div().text_size(15).font_semibold().text_color(t.foreground).child(title))
      .child(div().flex_1().min_h(0).overflow_y_scrollbar().text_color(t.muted).child(detail))
      .child(
        h_flex()
          .justify_end()
          .gap(8)
          .text_size(12)
          .child(button("cancel", "Cancel", "Esc", t.raised, t.foreground, () => this.done()))
          .when(subs.length > 0, (el) => el.child(button("park", "Park", "P", t.raised, t.foreground, () => this.park())))
          .child(button("close", "Close", "↵", t.solid, t.solid_foreground, () => this.closeTarget())),
      );
  }
}
