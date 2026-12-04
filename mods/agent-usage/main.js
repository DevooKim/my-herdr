// 사이드바의 에이전트 사용량 카드. 에이전트마다 원형 게이지 하나를 그린다.
// props.slot이 "top"인 copy는 사이드바 맨 위 줄에 들어간다. 사이드바가 rail로 접히면 그 줄은 창 버튼이 차지하므로
// 게이지를 그리지 않고, 대신 아래 RAIL_ID 블록의 copy를 보이게 한다.
// 바깥 원은 주간 한도, 안쪽 원은 5시간 한도의 남은 비율이다. 한도가 하나뿐이면 원도 하나다.
// 카드에 포인터를 올리면 세부 사항이 뜨고, 누르면 같은 내용이 popup으로 고정된다.
// 사용량은 직접 읽지 않고 status-right가 shared "agent-usage"에 올려 둔 값을 쓴다.

import { View, div, svg, image, PathBuilder } from "gpui-kit";
import { v_flex, h_flex, HoverCard } from "gpui-base";
import { theme, props, shared, setShared, layout, settings, run, openOverlay, closeOverlay, checking, window as appWindow } from "herdr";

const KEY = "agent-usage";
const AT_KEY = "agent-usage.at";
// popup이 열리고 닫힐 때 사이드바 copy를 다시 그리게 하는 신호다. 값 자체는 쓰지 않는다.
const POPUP_KEY = "agent-usage.popup";
const REOPEN_GUARD_MS = 400;
const GAP = 6; // 카드와 세부 사항 사이 간격

// Grok 로고는 흑백이라 테마 글자색을 쓴다.
const BRAND = { claude: "#D97757", codex: "#10A37F", antigravity: "#3186FF" };

const SIDE_PAD = 8;
const CARD_TOP = 8;
const CARD_H = 52;
const RING = 36;
const RAIL_RING = 20;
const RAIL_ID = "usage";
const TOP_CARD_H = 28;
const TOP_RING = 26;
const TOP_BORDER = 2;
// 맨 위 줄에서 카드 아래로 남는 높이: 블록 38px에서 카드가 세로 가운데에 놓일 때의 여백 4px과 아래 테두리.
const TOP_BELOW = 4 + TOP_BORDER;
const TRAFFIC_LIGHTS_W = 76;
const STROKE = 2;

// 세부 사항은 카드 바로 아래에 카드와 같은 너비로 뜬다. 카드 너비를 알 수 없을 때만 이 값을 쓴다.
const WIDTH = 320;
const PAD = 14;
const HEAD = 30;
const SECTION_PAD = 10;
const SECTION_HEAD = 30;
const ROW = 64;
const STATS = 22;
const NOTE = 20;
const barWidth = (width) => width - PAD * 2 - 4; // 4: 테두리 두께 2px의 양쪽

// 사이드바 copy와 popup copy는 이 모듈을 함께 쓴다. 카드를 다시 눌렀을 때 popup을 닫는 데 쓴다.
// 카드 밖을 누른 것으로 보고 Herdr가 popup을 먼저 닫을 수 있어, 닫힌 시각도 남겨 같은 누름으로 다시 열리지 않게 한다.
const popupState = { open: null, closedAt: 0 };

function find(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const c of node.children ?? []) {
    const f = find(c, id);
    if (f) return f;
  }
  return null;
}

// rail 여부는 플래그가 아니라 사이드바 너비로 정한다. 가장자리를 끌어 좁혀도 rail이 된다.
const sidebarWidth = () => find(layout(), "sidebar")?.size?.px ?? null;
const narrow = () => (sidebarWidth() ?? Infinity) < 160;
const zoom = () => Number(settings().zoom) || 1;

function syncRail(collapsed) {
  if (checking()) return;
  const rail = find(layout(), RAIL_ID);
  if (rail && Boolean(rail.hidden) === collapsed) run(collapsed ? "layout.show" : "layout.hide", { id: RAIL_ID });
}

const remaining = (r) => (r.used === null ? null : Math.max(0, 100 - r.used));

// 한도 창에서 남은 시간의 비율(0~100). 창 길이를 모르면 null.
// 남은 사용량이 이 비율보다 적으면 리셋 전에 한도에 닿을 속도다.
function timeLeft(r) {
  if (!r.span || !r.resets) return null;
  return Math.min(100, Math.max(0, ((r.resets - Date.now()) / r.span) * 100));
}

function level(t, r) {
  const rest = remaining(r);
  if (rest === null) return t.dim;
  if (rest <= 20) return t.blocked;
  const time = timeLeft(r);
  if (time !== null && rest < time - 5) return t.working;
  return t.ansi2;
}

function resetText(ms) {
  const d = new Date(ms);
  const h = d.getHours();
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${h < 12 ? "오전" : "오후"} ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} 초기화`;
}

function ago(ms) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return "방금";
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86400)}일 전`;
}

function logo(t, p, size) {
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(BRAND[p.id] ?? t.foreground) : image(p.icon).w(size).h(size).flex_none();
}

// 한 변이 size인 영역 가운데에서, 12시 방향부터 시계 방향으로 fraction(0~1)만큼 도는 호.
// arc_to는 반 바퀴를 넘는 호를 찌그러뜨린다. 그래서 4분의 1바퀴 이하로 나눠 잇는다.
function arc(size, radius, fraction, width) {
  const c = size / 2;
  const path = PathBuilder.stroke(width).move_to(c, c - radius);
  const pieces = Math.max(1, Math.ceil(fraction * 4));
  for (let i = 1; i <= pieces; i++) {
    const angle = (fraction * 2 * Math.PI * i) / pieces;
    path.arc_to(radius, radius, 0, false, true, c + radius * Math.sin(angle), c - radius * Math.cos(angle));
  }
  return path.build();
}

const painted = (path, color) => window.paint_path(path, color).absolute().top(0).left(0).size_full();

function circle(t, size, radius, r) {
  const rest = r ? remaining(r) : null;
  const track = painted(arc(size, radius, 1, STROKE), t.hover);
  return rest ? [track, painted(arc(size, radius, rest / 100, STROKE), level(t, r))] : [track];
}

// 원은 에이전트가 가진 한도만큼만 바깥쪽부터 그린다. 주간·5시간이 있으면 그 둘을, 없으면 첫 한도 하나를 쓴다.
function ringRows(p) {
  const main = ["week", "short"].map((key) => p.rows.find((r) => r.key === key)).filter(Boolean);
  return main.length ? main : p.rows.slice(0, 1);
}

function ring(t, p, size, logoSize) {
  const outerR = size / 2 - STROKE / 2;
  return div().relative().size(size).flex_none().flex().items_center().justify_center()
    .children(ringRows(p).flatMap((r, i) => circle(t, size, outerR - i * (STROKE + 2), r)))
    .when(logoSize > 0, (el) => el.child(logo(t, p, logoSize)));
}

// ---- 세부 사항 --------------------------------------------------------------

const sectionHeight = (p) => SECTION_PAD * 2 + SECTION_HEAD + p.rows.length * ROW + (p.stats ? STATS : 0) + (p.note ? NOTE : 0);

function detailHeight(providers) {
  const body = providers.length ? providers.reduce((sum, p) => sum + sectionHeight(p), 0) + (providers.length - 1) : 40;
  return 4 + PAD + HEAD + body + PAD / 2;
}

function limitRow(t, r, BAR_W) {
  const rest = remaining(r);
  const time = timeLeft(r);
  const color = level(t, r);
  const fill = rest === null ? 0 : Math.round((BAR_W * rest) / 100);
  const mark = time === null ? null : Math.min(BAR_W - 2, Math.round((BAR_W * time) / 100));
  return v_flex().h(ROW).flex_none().justify_center().gap(5)
    .child(h_flex().items_center().justify_between().text_size(12.5)
      .child(div().text_color(t.foreground).child(r.label))
      .child(div().font_medium().text_color(rest === null ? t.dim : t.foreground).child(rest === null ? "–" : `${rest}% 남음`)))
    .child(div().relative().w(BAR_W).h(10).flex_none()
      .child(div().absolute().top(2).left(0).w(BAR_W).h(6).rounded(3).bg(t.hover))
      .child(div().absolute().top(2).left(0).w(fill).h(6).rounded(3).bg(color))
      .when(mark !== null, (el) => el.child(div().absolute().top(0).left(mark).w(2).h(10).rounded(1).bg(t.foreground))))
    .child(div().h(14).text_size(11).text_color(t.dim).child(r.resets ? resetText(r.resets) : "새 기록 없음"));
}

function section(t, p, barW) {
  return v_flex().h(sectionHeight(p)).flex_none().py(SECTION_PAD)
    .child(h_flex().h(SECTION_HEAD).gap(8).items_center()
      .child(ring(t, p, 24, 0))
      .child(logo(t, p, 14))
      .child(div().text_size(13.5).font_semibold().text_color(t.foreground).child(p.name))
      .when(Boolean(p.plan), (el) => el.child(div().text_size(11.5).text_color(BRAND[p.id] ?? t.muted).child(String(p.plan))))
      .child(div().flex_1())
      .when(Boolean(p.asOf), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(`${ago(p.asOf)} 기록`))))
    .children(p.rows.map((r) => limitRow(t, r, barW)))
    .when(Boolean(p.stats), (el) => el.child(h_flex().h(STATS).gap(14).items_center().text_size(12)
      .children(p.stats.map(([name, value]) => h_flex().gap(5)
        .child(div().text_color(t.dim).child(name))
        .child(div().font_medium().text_color(t.foreground).child(value))))))
    .when(Boolean(p.note), (el) => el.child(div().h(NOTE).flex().items_center().truncate().text_size(11.5).text_color(t.dim).child(p.note)));
}

function detail(t, providers, at, width) {
  const sections = providers.flatMap((p, i) => [
    ...(i ? [div().h(1).flex_none().bg(t.border)] : []),
    section(t, p, barWidth(width)),
  ]);
  return v_flex().w(width).h(detailHeight(providers)).px(PAD).pt(PAD).pb(PAD / 2)
    .bg(t.popover).rounded(8).border_2().border_color(t.accent).shadow_lg().overflow_hidden().text_color(t.foreground)
    .child(h_flex().h(HEAD).flex_none().items_center().border_b(2).border_color(t.border)
      .child(div().flex_1().text_size(12).font_semibold().text_color(t.muted).child("에이전트 사용량"))
      .when(Boolean(at), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(ago(at)))))
    .when(!providers.length, (el) => el.child(div().h(40).flex().items_center().text_size(12.5).text_color(t.dim).child("보여 줄 사용량이 없습니다.")))
    .children(sections);
}

// ---- View -----------------------------------------------------------------

export default class AgentUsage extends View {
  init(_props, cx) {
    this.popup = props()?.overlay ?? null;
    if (checking()) return;
    if (this.popup) {
      popupState.open = this.popup;
      setShared(POPUP_KEY, Date.now());
    }
    // 남은 시간 표시와 게이지 색은 시간이 흐르면 달라진다.
    cx.timer.every(60_000, (cx) => { if (appWindow()?.visible !== false) cx.notify(); });
  }

  close() {
    if (!this.popup) return;
    if (popupState.open === this.popup) popupState.open = null;
    popupState.closedAt = Date.now();
    setShared(POPUP_KEY, Date.now());
  }

  toggle(providers, width) {
    if (this.wasOpen) return closeOverlay(this.wasOpen);
    if (Date.now() - popupState.closedAt < REOPEN_GUARD_MS) return;
    const p = this.pressed;
    openOverlay({
      mod: "agent-usage",
      kind: "popup",
      frame: "none",
      width,
      height: detailHeight(providers),
      props: { width },
      ...(p ? { at: { x: Math.max(8, p.left), y: p.bottom + GAP } } : {}),
    });
  }

  render() {
    const t = theme();
    const providers = shared(KEY) ?? [];
    const at = shared(AT_KEY) ?? null;
    if (this.popup) return detail(t, providers, at, props()?.width ?? WIDTH);

    shared(POPUP_KEY);
    const collapsed = narrow();
    const top = props()?.slot === "top";
    const bar = h_flex().size_full().bg(t.chrome).border_b(TOP_BORDER).border_color(t.border);
    if (top) {
      syncRail(collapsed);
      if (collapsed) return bar;
    }
    const width = collapsed || !sidebarWidth() ? WIDTH : sidebarWidth() - SIDE_PAD * 2;
    const shown = providers.filter((p) => p.rows.length);
    const shape = top
      ? h_flex().h(TOP_CARD_H).px(6).gap(10).rounded(8)
      : (collapsed ? v_flex().gap(4).justify_center() : h_flex().justify_around().border_2().border_color(t.border).rounded(10)).w_full().h(CARD_H);
    const rings = top
      ? shown.map((p) => ring(t, p, TOP_RING, 10))
      : collapsed ? shown.slice(0, 2).map((p) => ring(t, p, RAIL_RING, 0)) : shown.map((p) => ring(t, p, RING, 12));
    const card = shape.id("usage-card").items_center().cursor_pointer()
      .hover((s) => s.bg(t.hover))
      // 클릭 이벤트에는 위치가 없어 mouse down에서 popup이 뜰 자리를 받아 둔다.
      .on_mouse_down("left", (e, cx) => {
        // 맨 위 줄은 창을 끄는 영역이라, 누름을 여기서 멈춰야 카드 클릭이 된다.
        if (top) cx.stop_propagation();
        this.wasOpen = popupState.open;
        const cardLeft = e.position.x - (e.local_position?.x ?? 0);
        const cardTop = e.position.y - (e.local_position?.y ?? 0);
        this.pressed = top
          ? { left: SIDE_PAD * zoom(), bottom: cardTop + (TOP_CARD_H + TOP_BELOW) * zoom() }
          : { left: cardLeft, bottom: cardTop + CARD_H * zoom() };
      })
      .on_click(() => this.toggle(providers, width))
      .children(rings)
      .when(!shown.length, (el) => el.child(div().text_size(11.5).text_color(t.dim).child(collapsed ? "–" : "사용량 없음")));
    // popup이 고정돼 있으면 같은 내용의 hover 카드를 겹쳐 띄우지 않는다.
    const body = popupState.open
      ? card
      : HoverCard.new("usage-hover").anchor(top ? "top_right" : "top_left").open_delay(200).close_delay(100)
        .trigger(card)
        .content(div().pt(GAP + (top ? TOP_BELOW : 0)).child(detail(t, providers, at, width)));
    if (top) {
      const mac = appWindow()?.platform === "macos" && !appWindow()?.fullscreen;
      return bar.pl(mac ? TRAFFIC_LIGHTS_W : 14).pr(SIDE_PAD).items_center().justify_end().child(body);
    }
    return v_flex().size_full().bg(t.chrome).pt(CARD_TOP).px(collapsed ? 0 : SIDE_PAD).child(body);
  }
}
