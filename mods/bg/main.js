// pane 없이 도는 하위 터미널(백그라운드) 목록. ↑/↓로 고르고 Enter로 peek을 연다.
// 레이아웃의 크기 0 블록으로도 떠 있다가 bg.keep을 받으면 peek 중인 터미널을 탭으로 꺼낸다.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { terminals, run, theme, props, closeOverlay, panes, spaces, focused, nextCommand, checking, layout } from "herdr";


// 팝업 테두리 굵기는 지금 layout에서 선택된 pane의 강조 테두리(pane focus) 굵기를 따른다.
function focusWidth() {
  const style = (n) => n && (n.content?.pane ?? (n.children ?? []).map(style).find(Boolean));
  return style(layout())?.focus?.width ?? 2;
}

function programIcon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function nameOf(x) {
  return x?.name || x?.program?.name || x?.address || "terminal";
}

function rows() {
  const all = terminals();
  const inPane = new Set(panes().map((p) => p.terminal).filter(Boolean));
  return all
    .filter((x) => x.state === "live" && x.parent && !inPane.has(x.address))
    .map((x) => ({ x, agent: Boolean(x.agent) || Boolean(x.program?.agent), parent: all.find((k) => k.address === x.parent) }));
}

// peek의 Keep과 같은 규칙: pane은 그 터미널의 machine에 있는 스페이스에만 생긴다.
// 보고 있는 스페이스가 같은 machine이면 거기, 아니면 가장 가까운 조상의 스페이스, 없으면 첫 스페이스.
function keepSpace(terminal, parent) {
  const machine = terminal?.includes("/") ? terminal.split("/")[0] : null;
  const all = spaces();
  const shown = all.find((s) => s.active) ?? all[0];
  if ((shown?.machine ?? null) === machine) return shown;
  const there = all.filter((s) => (s.machine ?? null) === machine);
  if (there.length < 2) return there[0];
  const allPanes = panes();
  const allTerminals = terminals();
  const seen = new Set();
  while (parent && !seen.has(parent)) {
    seen.add(parent);
    const tab = allPanes.find((p) => p.terminal === parent)?.tab;
    const space = there.find((s) => s.tabs.some((c) => c.id === tab));
    if (space) return space;
    parent = allTerminals.find((t) => t.address === parent)?.parent;
  }
  return there[0];
}

// peek 중에는 키보드를 peek한 터미널이 잡고 있어 focused()의 pane이 null이다. 그때만 동작한다.
function keepPeeked() {
  const f = focused();
  if (!f || f.pane || !f.terminal) return;
  const terminal = f.terminal;
  const home = panes().some((p) => p.terminal === terminal);
  if (!home) {
    const space = keepSpace(terminal, terminals().find((x) => x.address === terminal)?.parent);
    if (!space) return;
    if (!space.active) run("space.select", { id: space.id });
  }
  run(home ? "pane.focus" : "terminal.keep", { terminal });
  run("overlay.close");
}

export default class Background extends View {
  init(_props, cx) {
    if (!props()?.overlay) {
      if (checking()) return;
      cx.spawn(async () => {
        for (;;) if ((await nextCommand()) === "keep") keepPeeked();
      });
      return;
    }
    this.at = 0;
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  // View.close는 Herdr가 뷰를 내릴 때 부르는 이름이라 쓰지 않는다.
  dismiss() {
    closeOverlay(props().overlay);
  }

  peek(r) {
    if (!r) return;
    this.dismiss();
    run("terminal.peek", { terminal: r.x.address });
  }

  status(t, r) {
    if (!r.agent) return null;
    const st = r.x.status;
    if (st === "working") return svg("mods/my-workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(1200);
    const label = { blocked: "needs you", done: "finished", idle: "idle" }[st] ?? "idle";
    return h_flex().flex_none().gap(6).items_center().text_size(11).text_color(t[st] ?? t.dim)
      .child(div().size(7).rounded(4).bg(t[st] ?? t.dim))
      .child(label);
  }

  render() {
    if (!props()?.overlay) return div();
    const t = theme();
    const list = rows();
    this.at = Math.max(0, Math.min(this.at, list.length - 1));
    const row = (r, i) =>
      h_flex()
        .id(`bg-${r.x.address}`)
        .h(40)
        .px(10)
        .gap(10)
        .rounded(7)
        .items_center()
        .cursor_pointer()
        .when(i === this.at, (el) => el.bg(t.hover))
        .hover((s) => s.bg(t.hover))
        .on_click(() => this.peek(r))
        .child(programIcon(r.x.program, 14, t.foreground) ?? div().w(14).flex_none().text_color(t.dim).child("›"))
        .child(
          v_flex().flex_1().min_w(0)
            .child(div().truncate().text_color(t.foreground).child(nameOf(r.x)))
            .child(div().truncate().text_size(11).text_color(t.dim).child(`${r.x.address} · from ${r.parent ? nameOf(r.parent) : r.x.parent}${r.x.cwd ? ` · ${r.x.cwd.replace(/^\/Users\/[^/]+/, "~")}` : ""}`)),
        )
        .when(r.agent, (el) => el.child(this.status(t, r)));
    return v_flex()
      .id("bg")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        const k = e.keystroke;
        if (k === "escape") this.dismiss();
        else if (k === "down") this.at = Math.min(this.at + 1, list.length - 1);
        else if (k === "up") this.at = Math.max(this.at - 1, 0);
        else if (k === "enter") this.peek(list[this.at]);
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .w_full()
      .min_h(0)
      .p(18)
      .gap(10)
      .bg(t.popover)
      .rounded(8)
      .border(focusWidth())
      .border_color(t.accent)
      .shadow_lg()
      .overflow_hidden()
      .text_size(13)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Background"))
        .child(div().text_size(11).text_color(t.dim).child("↵ peek · Esc")))
      .child(list.length
        ? v_flex().id("bg-list").h(Math.min(list.length * 40, 360)).min_h(0).overflow_y_scrollbar().children(list.map(row))
        : div().py(12).text_color(t.dim).child("No background terminals."));
  }
}
