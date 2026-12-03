// A pane's header, for layouts that frame their panes:
//   { "tab": "active", "pane": { "header": { "content": { "mod": "my-pane" } } } }
// Shows the program's icon (the app's program table), the agent's name or
// the terminal's title, the folder, and the agent's status; buttons split, zoom and close
// this pane. Props from the app: { pane, terminal }. Click: focus the pane.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, layout, terminals } from "herdr";

// 헤더는 테마 background 색을 쓰되 불투명도만 이 비율로 줄인다.
const HEADER_OPACITY = 0.1;

// "#rrggbb" 또는 "#rrggbbaa"의 알파에 factor를 곱한다. 다른 표기는 그대로 둔다.
function fade(color, factor) {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color ?? "");
  if (!m) return color;
  const alpha = Math.round((m[2] ? parseInt(m[2], 16) : 255) * factor);
  return `#${m[1]}${alpha.toString(16).padStart(2, "0")}`;
}

// Match the first visible tab frame, including the active child of a stack.
function paneFrame(node) {
  if (!node || node.hidden) return null;
  if (node.content?.tab && node.content.pane) return node.content.pane;
  let children = node.children ?? [];
  if (node.type === "stack") {
    const visible = children.filter(child => !child.hidden);
    children = [visible.find(child => child.id === node.active) ?? visible[0]];
  }
  for (const child of children) {
    const frame = paneFrame(child);
    if (frame) return frame;
  }
  return null;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

export default class Pane extends View {
  init() { this.hovered = false; }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/my-pane/${icon}.svg`).size(14));
  }

  render(cx) {
    const t = theme();
    const p = this.me();
    if (!p) return div();
    const name = p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || "shell";
    const pic = icon(p.program, 14, t.dim);
    const st = p.status;
    const pane = p.pane;
    // 다른 터미널이 띄운 하위 에이전트는 pane을 거두고 백그라운드로 돌려보낼 수 있다.
    const sub = Boolean(p.terminal) && terminals().some((x) => x.address === p.terminal && x.parent);
    const frame = paneFrame(layout());
    const bottom = frame?.header?.position === "bottom";
    // 테두리 안쪽에 맞도록 프레임 반경에서 테두리 두께를 뺀다.
    const radius = Math.max(0, (frame?.radius ?? 0) - (frame?.border?.width ?? 0));
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(10)
      .gap(8)
      .items_center()
      .bg(fade(t.background, HEADER_OPACITY))
      .when(bottom, el => el.rounded_b(radius))
      .when(!bottom, el => el.rounded_t(radius))
      .when(bottom, el => el.border_t(2))
      .when(!bottom, el => el.border_b(2))
      .border_color(t.border)
      .text_size(12)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(t.foreground).child(name))
      .when(Boolean(p.terminal), el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).border_1().border_color(t.border).bg(t.hover).text_size(10.5).text_color(t.foreground).child(p.terminal)))
      .child(div().flex_1().truncate().text_color(t.dim).child(folder(p.cwd)))
      .when(st === "working", el => el.child(svg("mods/my-workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(1200)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })))
      .when(Boolean(p.branch), el => el.child(h_flex().flex_none().max_w(220).gap(4).items_center().text_color(t.dim)
        .child(svg("mods/workspace-chrome/branch.svg").size(12).flex_none())
        .child(div().truncate().child(p.branch))))
      // 호버 버튼이 나타나도 자리가 움직이지 않도록 맨 오른쪽에 둔다.
      .when(sub, el => el.child(div()
        .id(`ph-p-${pane}`)
        .flex_none()
        .px(8)
        .py(2)
        .rounded(5)
        .text_color(t.muted)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); run("terminal.park", { terminal: p.terminal }); })
        .child("↙ park")));
  }
}
