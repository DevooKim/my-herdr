// 푸터 오른쪽 블록. 시스템 CPU·메모리 칩, jk 빌드 칩, 에이전트 사용량 칩을 나란히 그린다.
// props().view에 따라 다른 화면을 그린다.
//   (없음): 푸터 블록
//   "usage" 또는 overlay로 열림: 사용량 팝업
//   "jk-panel": 사이드 패널의 Jenkins 화면
//   "card": 사이드바의 사용량 카드
// 사용량은 shared "agent-usage"에, 푸터에 보일 에이전트는 "agent-usage.chip"({ [id]: boolean })에 둔다.

import { View, div } from "gpui-kit";
import { h_flex, HoverCard } from "gpui-base";
import { theme, props, shared, setShared, openOverlay, closeOverlay, checking, settings, layout, run, window } from "herdr";
import { readAll } from "./sources.js";
import { panel, heightOf, ahead, level, logo, WIDTH } from "./panel.js";
import { card, POPUP_KEY } from "./card.js";
import { jkState, refreshJk, running, jkChipBody, jkHover, jkPanel } from "./jk.js";
import { refreshSys, sysChip } from "./sys.js";
import { BranchChip, BRANCH_POLL_MS } from "./branch.js";

const POLL_MS = 60_000;
const SYS_POLL_MS = 5_000;
// 창이 최소화되거나 가려져 화면에 없으면 주기 작업을 건너뛴다. 다시 보이면 다음 주기에 이어서 읽는다.
const shown = () => window()?.visible !== false;
const KEY = "agent-usage";
const AT_KEY = "agent-usage.at";
const CHIP_KEY = "agent-usage.chip";
const CHIP_DEFAULT = { claude: true, codex: true, antigravity: true };
const POPUP_GAP = 6; // 팝업과 푸터 위쪽 경계 사이 간격
const REOPEN_GUARD_MS = 400;

// 푸터 copy와 팝업 copy는 이 모듈을 함께 쓴다. 사용량 칩을 다시 눌렀을 때 팝업을 닫는 데 쓴다.
// 칩 밖을 누른 것으로 보고 Herdr가 팝업을 먼저 닫을 수 있어, 닫힌 시각도 남겨 같은 누름으로 다시 열리지 않게 한다.
const usageState = { open: null, closedAt: 0 };

const inChip = (id) => ({ ...CHIP_DEFAULT, ...(shared(CHIP_KEY) ?? {}) })[id] === true;
const pct = (r) => (r.used === null ? "–" : `${r.used}%`);
const zoom = () => Number(settings().zoom) || 1;

function find(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const c of node.children ?? []) {
    const f = find(c, id);
    if (f) return f;
  }
  return null;
}

export default class StatusRight extends View {
  init(_props, cx) {
    const view = props()?.view ?? (props()?.overlay ? "usage" : null);
    this.view = view;
    this.providers = shared(KEY) ?? [];
    this.at = shared(AT_KEY) ?? null;
    this.loading = false;
    this.jkEnabled = props()?.jk !== false;
    // 칩을 감춰도 사용량은 계속 읽는다. 사이드바 카드가 같은 shared 값을 쓴다.
    this.usageEnabled = props()?.usage !== false;
    this.jkReading = false;
    this.jkNextAt = 0;
    if (view === "usage") usageState.open = props()?.overlay ?? null;
    if (checking()) return;
    // 진행 중인 빌드의 경과 시간과 진행 막대는 매초 갱신한다.
    if (this.jkEnabled) cx.timer.every(1_000, (cx) => { if (shown() && jkState().pipelines?.some(running)) cx.notify(); });
    if (view === "usage") {
      setShared(POPUP_KEY, { open: props()?.overlay ?? null, closedAt: 0 });
      cx.timer.every(15_000, (cx) => { if (shown()) cx.notify(); });
      if (!this.providers.length) this.refresh(cx, false);
      return;
    }
    if (view === "card") {
      // 게이지 색은 시간이 흐르면 달라진다.
      cx.timer.every(60_000, (cx) => { if (shown()) cx.notify(); });
      return;
    }
    if (view) return;
    cx.timer.every(POLL_MS, (cx) => { if (shown()) this.refresh(cx, false); });
    this.refresh(cx, false);
    if (this.jkEnabled) {
      this.readJk(cx);
      cx.timer.every(5_000, (cx) => { if (shown() && Date.now() >= this.jkNextAt) this.readJk(cx); });
    }
    this.readSys(cx);
    cx.timer.every(SYS_POLL_MS, (cx) => { if (shown()) this.readSys(cx); });
    // branch: true면 CPU 왼쪽에 브랜치 칩을 둔다.
    if (props()?.branch) {
      this.branch = new BranchChip();
      this.branch.refresh(cx);
      cx.timer.every(BRANCH_POLL_MS, (cx) => { if (shown()) this.branch.refresh(cx); });
    }
  }

  readSys(cx) {
    if (this.sysReading) return;
    this.sysReading = true;
    cx.spawn(async (cx) => {
      await refreshSys().catch(() => {});
      this.sysReading = false;
      cx.notify();
    });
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

  readJk(cx) {
    if (this.jkReading) return;
    this.jkReading = true;
    cx.spawn(async (cx) => {
      this.jkNextAt = await refreshJk().catch(() => Date.now() + 60_000);
      this.jkReading = false;
      cx.notify();
    });
  }

  close() {
    if (this.view !== "usage") return;
    if (usageState.open === props()?.overlay) usageState.open = null;
    usageState.closedAt = Date.now();
    setShared(POPUP_KEY, { open: null, closedAt: usageState.closedAt });
  }

  toggleUsage() {
    if (this.wasOpen) return closeOverlay(this.wasOpen);
    if (Date.now() - usageState.closedAt < REOPEN_GUARD_MS) return;
    this.openUsage();
  }

  // popup은 포인터에서 아래로 열리고 크기는 zoom만큼 커진다. 그래서 푸터 위쪽 경계 바로 위에 오도록 직접 위치를 준다.
  // 클릭 이벤트에는 위치가 없어 mouse down에서 받아 둔 위치를 쓴다.
  openUsage() {
    const z = zoom();
    const height = heightOf(this.providers);
    const p = this.pressed;
    openOverlay({
      mod: "status-right",
      kind: "popup",
      frame: "none",
      width: WIDTH,
      height,
      ...(p ? { at: { x: Math.max(8, p.x - WIDTH * z + 40), y: Math.max(8, p.top - POPUP_GAP - height * z) } } : {}),
      props: { view: "usage" },
    });
  }

  toggleJkPanel() {
    const root = layout();
    const panel = find(root, "panel"), body = find(root, "panel-body");
    if (panel && !panel.hidden && body?.active === "jk") run("layout.hide", { id: "panel" });
    else { run("layout.select", { stack: "panel-body", child: "jk" }); run("layout.show", { id: "panel" }); }
  }

  usageChip(t, p) {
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
    if (this.view === "jk-panel") return jkPanel(t);
    if (this.view === "card") return card(t, this, shared(KEY) ?? []);
    if (this.view === "usage") {
      const toggle = (id, cx) => {
        setShared(CHIP_KEY, { ...CHIP_DEFAULT, ...(shared(CHIP_KEY) ?? {}), [id]: !inChip(id) });
        cx.notify();
      };
      // ↻만 캐시를 건너뛰고 새로 읽는다.
      return panel(t, this.providers, this.loading, (_e, cx) => { this.refresh(cx, true); cx.notify(); }, { on: inChip, toggle }, this.at);
    }
    const shown = this.providers.filter((p) => p.rows.length && inChip(p.id));
    // 클릭 범위는 칩이 그려진 부분뿐이다.
    const chipBox = (id) => h_flex().id(id).h_full().px(6).gap(14).items_center().rounded(5).cursor_pointer().hover((s) => s.bg(t.hover));
    const jk = this.jkEnabled
      ? HoverCard.new("jk-hover").anchor("bottom_center").open_delay(300).close_delay(100)
        .trigger(chipBox("jk-chip").on_click(() => this.toggleJkPanel()).child(jkChipBody(t)))
        .content(div().pb(POPUP_GAP).child(jkHover(t)))
      : null;
    const usage = chipBox("usage-chip")
      .on_mouse_down("left", (e) => {
        this.wasOpen = usageState.open;
        this.pressed = { x: e.position.x, top: e.position.y - (e.local_position?.y ?? 0) };
      })
      .on_click(() => this.toggleUsage())
      .children(shown.map((p) => this.usageChip(t, p)))
      .when(!shown.length, (el) => el.child(div().text_color(t.dim).child(this.loading && !this.providers.length ? "사용량 읽는 중…" : "사용량")));
    return h_flex().size_full().px(8).gap(4).items_center().justify_end()
      .bg(t.chrome).border_t(2).border_color(t.border)
      .text_size(11.8).text_color(t.muted)
      .when(Boolean(this.branch), (el) => {
        // 포커스가 다른 폴더로 옮겨 가면 다음 주기를 기다리지 않고 바로 읽는다.
        if (!checking() && this.branch.stale()) this.branch.refresh(cx);
        const chip = this.branch.render(t);
        return chip ? el.child(chip) : el;
      })
      .child(sysChip(t))
      .when(Boolean(jk), (el) => el.child(jk))
      .when(this.usageEnabled, (el) => el.child(usage));
  }
}
