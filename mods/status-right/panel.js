// 사용량 팝업. 에이전트마다 한 구역을 두고 구분선으로 나눈다.
// 팝업은 위로 열리므로 열기 전에 높이를 알아야 해서 모든 크기를 고정값으로 둔다.

import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { layout } from "herdr";

// 팝업 테두리 굵기는 지금 layout에서 선택된 pane의 강조 테두리(pane focus) 굵기를 따른다.
function focusWidth() {
  const style = (n) => n && (n.content?.pane ?? (n.children ?? []).map(style).find(Boolean));
  return style(layout())?.focus?.width ?? 2;
}

// Grok 로고는 흑백이라 테마 글자색을 쓴다.
const BRAND = { claude: "#D97757", codex: "#10A37F", antigravity: "#3186FF" };
export const brand = (t, id) => BRAND[id] ?? t.foreground;

export const WIDTH = 360;
const PAD = 14;
const HEAD = 34;
const SECTION_HEAD = 30;
const ROW = 22;
const STATS = 22;
const NOTE = 20;
const SECTION_PAD = 10;
const LABEL_W = 84;
const PCT_W = 36;
const LEFT_W = 52;
const BAR_W = WIDTH - PAD * 2 - LABEL_W - PCT_W - LEFT_W - 8 * 3; // 8 * 3: 한 줄의 칸 사이 gap

const sectionHeight = (p) => SECTION_PAD * 2 + SECTION_HEAD + p.rows.length * ROW + (p.stats ? STATS : 0) + (p.note ? NOTE : 0);

export function heightOf(providers) {
  const body = providers.length ? providers.reduce((sum, p) => sum + sectionHeight(p), 0) + (providers.length - 1) : 40;
  return PAD + HEAD + body + PAD / 2;
}

// 한도 창에서 흐른 비율(0~100). 창 길이를 모르면 null.
// 사용량이 이 비율을 넘으면 리셋 전에 한도에 닿을 속도라서 주황색과 ▲로 알린다.
export function pace(r) {
  if (!r.span || !r.resets) return null;
  return Math.min(100, Math.max(0, 100 - ((r.resets - Date.now()) / r.span) * 100));
}

export const ahead = (r) => r.used !== null && pace(r) !== null && r.used > pace(r) + 5;

export function left(ms) {
  const m = Math.max(0, Math.round((ms - Date.now()) / 60_000));
  if (m < 60) return `${m}m`;
  if (m < 24 * 60) return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}m`;
  return `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`;
}

export function ago(ms) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return "방금";
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86400)}일 전`;
}

export function level(t, r) {
  if (r.used === null) return t.dim;
  if (r.used >= 80) return t.blocked;
  if (ahead(r)) return t.working;
  return t.foreground;
}

export function logo(t, p, size) {
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(brand(t, p.id)) : image(p.icon).w(size).h(size).flex_none();
}

function bar(t, color, r) {
  const fill = r.used === null ? 0 : Math.round((BAR_W * Math.min(r.used, 100)) / 100);
  return div().w(BAR_W).h(8).flex_none().rounded(2).bg(t.hover)
    .child(div().w(fill).h(8).rounded(2).bg(color));
}

function limitRow(t, color, r) {
  return h_flex().h(ROW).gap(8).items_center().text_size(12.5)
    .child(div().w(LABEL_W).flex_none().truncate().text_color(t.muted).child(r.label))
    .child(bar(t, color, r))
    .child(div().w(PCT_W).flex_none().text_right().font_medium().text_color(level(t, r)).child(r.used === null ? "–" : `${r.used}%`))
    .child(div().w(LEFT_W).flex_none().text_right().text_size(11.5).text_color(t.dim)
      .when(Boolean(r.resets), (el) => el.tooltip(`${new Date(r.resets).toLocaleString()} 리셋`))
      .child(r.resets ? left(r.resets) : ""));
}

// 푸터에 보일지 고르는 체크박스. 보여 줄 한도가 있는 구역에만 둔다.
function checkbox(t, color, p, chip) {
  const on = chip.on(p.id);
  return div().id(`chip-${p.id}`).size(15).flex_none().flex().items_center().justify_center().rounded(3).border_1().border_color(on ? color : t.dim)
    .text_size(10.5).font_bold().text_color(t.popover).cursor_pointer()
    .when(on, (el) => el.bg(color))
    .tooltip(on ? "푸터에서 숨기기" : "푸터에 표시")
    .on_click((_e, cx) => chip.toggle(p.id, cx))
    .child(on ? "✓" : "");
}

function section(t, p, chip) {
  const color = brand(t, p.id);
  return v_flex().h(sectionHeight(p)).flex_none().py(SECTION_PAD)
    .child(h_flex().h(SECTION_HEAD).gap(8).items_center()
      .child(logo(t, p, 16))
      .child(div().text_size(13.5).font_semibold().text_color(t.foreground).child(p.name))
      .when(Boolean(p.plan), (el) => el.child(div().text_size(11.5).text_color(color).child(String(p.plan))))
      .child(div().flex_1())
      .when(Boolean(p.asOf), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(`${ago(p.asOf)} 기록`)))
      .when(p.rows.length > 0, (el) => el.child(checkbox(t, color, p, chip))))
    .children(p.rows.map((r) => limitRow(t, color, r)))
    .when(Boolean(p.stats), (el) => el.child(h_flex().h(STATS).gap(14).items_center().text_size(12)
      .children(p.stats.map(([name, value]) => h_flex().gap(5)
        .child(div().text_color(t.dim).child(name))
        .child(div().font_medium().text_color(t.foreground).child(value))))))
    .when(Boolean(p.note), (el) => el.child(div().h(NOTE).flex().items_center().truncate().text_size(11.5).text_color(t.dim).child(p.note)));
}

export function panel(t, providers, loading, refresh, chip, at) {
  const sections = providers.flatMap((p, i) => [
    ...(i ? [div().h(1).flex_none().bg(t.border)] : []),
    section(t, p, chip),
  ]);
  return v_flex().id("usage-panel").w(WIDTH).h(heightOf(providers)).px(PAD).pt(PAD).pb(PAD / 2).rounded(8).border(focusWidth()).border_color(t.accent).shadow_lg().overflow_hidden().bg(t.popover).text_color(t.foreground)
    .child(h_flex().h(HEAD).gap(8).items_center().border_b(2).border_color(t.border)
      .child(div().flex_1().text_size(12).font_semibold().text_color(t.muted).child("에이전트 사용량"))
      .when(Boolean(at), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(ago(at))))
      .child(div().id("usage-refresh").size(22).flex().items_center().justify_center().rounded(5).text_size(13).text_color(t.dim).cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("새로고침")
        .on_click(refresh)
        .child(loading ? "…" : "↻")))
    .when(!providers.length, (el) => el.child(div().h(40).flex().items_center().text_size(12.5).text_color(t.dim).child(loading ? "읽는 중…" : "보여 줄 사용량이 없습니다.")))
    .children(sections);
}
