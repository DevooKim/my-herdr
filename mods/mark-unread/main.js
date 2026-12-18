// 푸터 칩. 누르면 포커스된 에이전트를 읽지 않음(done)으로 되돌린다.
// Herdr는 에이전트를 마지막으로 본 turn을 터미널 label `herdr.seen`에 남기고, 그 값이 지금 turn보다 작으면 done으로 보인다.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, agents, focused, hc, run } from "herdr";

// 한 번이라도 끝난 turn이 있고 지금 쉬고 있는 에이전트만 되돌릴 수 있다.
function target() {
  const terminal = focused()?.terminal;
  const a = terminal ? agents().find((x) => x.address === terminal) : null;
  return a && a.status === "idle" ? a : null;
}

async function markUnread(address) {
  const r = await hc(["get", address, "--json"]);
  const turn = r.code === 0 ? JSON.parse(r.stdout).turn : 0;
  if (!(turn > 0)) return;
  await hc(["label", address, `herdr.seen=${turn - 1}`]);
}

export default class MarkUnread extends View {
  render(cx) {
    const t = theme();
    const a = target();
    return h_flex().size_full().px(4).items_center().justify_end().bg(t.chrome).border_t(2).border_color(t.border).text_size(11.8)
      .child(h_flex().id("mark-unread-chip").h_full().px(6).gap(6).items_center().rounded(5)
        .text_color(a ? t.muted : t.dim)
        .when(Boolean(a), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).active((s) => s.bg(t.selected)))
        // 칩을 누르면 포커스가 푸터로 옮겨 갈 수 있어, 누른 순간의 에이전트를 기억해 두고 포커스를 돌려준다.
        // 포커스가 돌아올 때 Herdr가 에이전트를 다시 본 것으로 기록하지 않도록 포커스를 먼저 돌려준 뒤 label을 바꾼다.
        .on_mouse_down("left", () => { this.pressed = target()?.address ?? null; })
        .on_click(() => {
          const address = this.pressed;
          if (!address) return;
          run("pane.focus", { terminal: address });
          cx.spawn(() => markUnread(address));
        })
        .child(div().size(7).flex_none().rounded(4).bg(a ? t.done : t.dim))
        .child("읽지 않음"));
  }
}
