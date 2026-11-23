// 푸터 칩과 사용량 팝업. props().view가 "panel"이거나 overlay로 열리면 팝업을 그린다.
// 읽은 값은 shared "agent-usage"에 두어 팝업이 채워진 채로 열리게 한다.
// 푸터에 보일 에이전트는 shared "agent-usage.chip"({ [id]: boolean })에 둔다.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, props, shared, setShared, openOverlay, checking } from "herdr";
import { readAll } from "./sources.js";
import { panel, heightOf, left, ahead, level, logo, WIDTH } from "./panel.js";

const POLL_MS = 60_000;
const KEY = "agent-usage";
const AT_KEY = "agent-usage.at";
const CHIP_KEY = "agent-usage.chip";
const CHIP_DEFAULT = { claude: true, codex: true };

const inChip = (id) => ({ ...CHIP_DEFAULT, ...(shared(CHIP_KEY) ?? {}) })[id] === true;
const pct = (r) => (r.used === null ? "–" : `${r.used}%`);

function describe(p, r) {
  if (r.used === null) return `${p.name} ${r.label}: 리셋 후 보고 없음`;
  const rest = r.resets ? `, ${left(r.resets)} 후 리셋` : "";
  return `${p.name} ${r.label}: ${r.used}%${rest}${ahead(r) ? " (흐른 시간보다 빠름)" : ""}`;
}

export default class AgentUsage extends View {
  init(_props, cx) {
    this.popup = props()?.view === "panel" || Boolean(props()?.overlay);
    this.providers = shared(KEY) ?? [];
    this.at = shared(AT_KEY) ?? null;
    this.loading = false;
    this.pressedAt = null;
    if (checking()) return;
    if (this.popup) {
      cx.timer.every(15_000, (cx) => cx.notify());
      // 팝업은 칩이 읽어 둔 값으로 열린다. 비어 있을 때만 직접 읽는다.
      if (!this.providers.length) this.refresh(cx, false);
      return;
    }
    cx.timer.every(POLL_MS, (cx) => this.refresh(cx, false));
    this.refresh(cx, false);
  }

  refresh(cx, force) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        this.providers = await readAll(force);
        this.at = Date.now();
        setShared(KEY, this.providers);
        setShared(AT_KEY, this.at);
      } catch {
        // 읽기에 실패하면 이전 값을 유지한다.
      }
      this.loading = false;
      cx.notify();
    });
  }

  // popup은 포인터에서 아래로 열리는데 푸터는 창 아래 끝이라 누른 자리 위로 연다.
  open() {
    const height = heightOf(this.providers);
    const p = this.pressedAt;
    openOverlay({
      mod: "agent-usage",
      kind: "popup",
      width: WIDTH,
      height,
      ...(p ? { at: { x: Math.max(8, p.x - WIDTH + 60), y: Math.max(8, p.y - height - 14) } } : {}),
      props: { view: "panel" },
    });
  }

  // 아이콘과 5시간·주간 퍼센트. 둘 중 하나라도 흐른 시간보다 빨리 쓰고 있으면 ▲를 붙인다.
  // 5시간·주간이 없는 에이전트(Gemini, Grok)는 첫 한도를 보여 준다.
  chip(t, p) {
    const main = p.rows.filter((r) => r.key === "short" || r.key === "week");
    const rows = main.length ? main : p.rows.slice(0, 1);
    return h_flex().flex_none().gap(5).items_center()
      .child(logo(t, p, 13))
      .children(rows.map((r, i) => h_flex().gap(3)
        .child(div().text_color(t.dim).child(`${i ? "· " : ""}${r.short}`))
        .child(div().text_color(level(t, r)).child(pct(r)))))
      .when(rows.some(ahead), (el) => el.child(div().text_size(9).text_color(t.working).child("▲")));
  }

  render(cx) {
    const t = theme();
    if (this.popup) {
      const toggle = (id, cx) => {
        setShared(CHIP_KEY, { ...CHIP_DEFAULT, ...(shared(CHIP_KEY) ?? {}), [id]: !inChip(id) });
        cx.notify();
      };
      // ↻만 캐시를 건너뛰고 새로 읽는다.
      return panel(t, this.providers, this.loading, (_e, cx) => { this.refresh(cx, true); cx.notify(); }, { on: inChip, toggle }, this.at);
    }
    const shown = this.providers.filter((p) => p.rows.length && inChip(p.id));
    // 클릭 범위는 칩이 그려진 부분뿐이다. 블록의 빈 왼쪽은 누르지 않는다.
    const chips = h_flex()
      .id("agent-usage")
      .h_full()
      .px(6)
      .gap(14)
      .items_center()
      .rounded(5)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .tooltip(shown.flatMap((p) => p.rows.map((r) => describe(p, r))).join("\n") || "에이전트 사용량")
      .on_mouse_down("left", (e) => { this.pressedAt = e.position; })
      .on_click(() => this.open())
      .children(shown.map((p) => this.chip(t, p)))
      .when(!shown.length, (el) => el.child(div().text_color(t.dim).child(this.loading && !this.providers.length ? "사용량 읽는 중…" : "사용량")));
    return h_flex()
      .size_full()
      .px(8)
      .items_center()
      .justify_end()
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(11.8)
      .text_color(t.muted)
      .child(chips);
  }
}
