// 푸터 칩. 누르면 포커스된 에이전트를 읽지 않음(done)으로 되돌린다.
// Herdr는 에이전트를 마지막으로 본 turn을 터미널 label `herdr.seen`에 남기고, 그 값이 지금 turn보다 작으면 done으로 보인다.
// 그 터미널이 화면에 남아 있으면 약 1.5초 뒤 다시 본 것으로 기록하므로, 먼저 다른 탭이나 스페이스를 보여 준다.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, agents, focused, spaces, hc, run } from "herdr";

// 한 번이라도 끝난 turn이 있고 지금 쉬고 있는 에이전트만 되돌릴 수 있다.
function target() {
  const terminal = focused()?.terminal;
  const a = terminal ? agents().find((x) => x.address === terminal) : null;
  return a && a.status === "idle" ? a : null;
}

function leave(address) {
  const a = agents().find((x) => x.address === address);
  if (!a) return;
  const space = spaces().find((s) => s.id === a.space);
  const other = space?.tabs.find((t) => t.id !== a.tab && !t.settled);
  if (other) return run("tab.select", { id: other.id });
  const next = spaces().find((s) => s.id !== a.space);
  if (next) run("space.select", { id: next.id });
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
        .on_mouse_down("left", (_e, cx) => {
          cx.stop_propagation();
          const address = target()?.address ?? null;
          if (!address) return;
          leave(address);
          cx.spawn(() => markUnread(address));
          this.rewrite?.cancel();
          this.rewrite = cx.timer.after(2000, (cx) => cx.spawn(() => markUnread(address)));
        })
        .child(div().size(7).flex_none().rounded(4).bg(a ? t.done : t.dim))
        .child("읽지 않음"));
  }
}
