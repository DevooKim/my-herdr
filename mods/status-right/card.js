// 사이드바의 에이전트 사용량 카드. 에이전트마다 원형 게이지 하나를 그린다.
// 바깥 원은 주간 한도, 안쪽 원은 5시간 한도의 남은 비율이다. 한도가 하나뿐이면 원도 하나다.
// 카드에 포인터를 올리면 사용량 패널이 뜨고, 누르면 같은 패널이 popup으로 고정된다.

import { div, PathBuilder } from "gpui-kit";
import { v_flex, h_flex, HoverCard } from "gpui-base";
import { shared, layout, settings, openOverlay, closeOverlay } from "herdr";
import { panel, heightOf, logo, WIDTH } from "./panel.js";

// 사용량 popup이 올려 두는 { open, closedAt }. open은 열려 있는 popup의 id다.
// 카드 밖을 누른 것으로 보고 Herdr가 popup을 먼저 닫을 수 있어, 닫힌 시각으로 같은 누름에 다시 열리지 않게 한다.
export const POPUP_KEY = "agent-usage.popup";
const REOPEN_GUARD_MS = 400;
const GAP = 6; // 카드와 패널 사이 간격

const SIDE_PAD = 8;
const CARD_BELOW = 8;
const CARD_H = 52;
const RING = 36;
const RAIL_RING = 20;
const STROKE = 2;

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

const remaining = (r) => (r.used === null ? null : Math.max(0, 100 - r.used));

// 한도 창에서 남은 시간의 비율(0~100). 창 길이를 모르면 null.
// 남은 사용량이 이 비율보다 적으면 리셋 전에 한도에 닿을 속도다.
function timeLeft(r) {
  if (!r.span || !r.resets) return null;
  return Math.min(100, Math.max(0, ((r.resets - Date.now()) / r.span) * 100));
}

function ringLevel(t, r) {
  const rest = remaining(r);
  if (rest === null) return t.dim;
  if (rest <= 20) return t.blocked;
  const time = timeLeft(r);
  if (time !== null && rest < time - 5) return t.working;
  return t.ansi2;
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
  return rest ? [track, painted(arc(size, radius, rest / 100, STROKE), ringLevel(t, r))] : [track];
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

// popup은 카드 위에 연다. 위쪽 자리가 모자라면 사이드바 오른쪽에 카드와 아래 끝을 맞춰 연다.
function toggle(view, providers) {
  if (view.wasOpen) return closeOverlay(view.wasOpen);
  if (Date.now() - (shared(POPUP_KEY)?.closedAt ?? 0) < REOPEN_GUARD_MS) return;
  const p = view.pressed;
  const z = zoom();
  const height = heightOf(providers);
  const above = p ? p.top - (GAP + height) * z : 0;
  const at = !p ? null
    : above >= 8 ? { x: Math.max(8, p.left), y: above }
    : { x: ((sidebarWidth() ?? 0) + GAP) * z, y: Math.max(8, p.top + (CARD_H - height) * z) };
  openOverlay({ mod: "status-right", kind: "popup", frame: "none", width: WIDTH, height, props: { view: "usage" }, ...(at ? { at } : {}) });
}

// `view`: 카드를 그리는 View. 누른 자리와 그때 열려 있던 popup을 여기에 적어 둔다.
export function card(t, view, providers, at) {
  const open = shared(POPUP_KEY)?.open ?? null;
  const collapsed = narrow();
  const shown = providers.filter((p) => p.rows.length);
  const shape = (collapsed ? v_flex().gap(4).justify_center() : h_flex().justify_around().border_2().border_color(t.border).rounded(10)).w_full().h(CARD_H);
  const rings = collapsed ? shown.slice(0, 2).map((p) => ring(t, p, RAIL_RING, 0)) : shown.map((p) => ring(t, p, RING, 12));
  const box = shape.id("usage-card").items_center().cursor_pointer()
    .hover((s) => s.bg(t.hover))
    // 클릭 이벤트에는 위치가 없어 mouse down에서 popup이 뜰 자리를 받아 둔다.
    .on_mouse_down("left", (e) => {
      view.wasOpen = open;
      view.pressed = { left: e.position.x - (e.local_position?.x ?? 0), top: e.position.y - (e.local_position?.y ?? 0) };
    })
    .on_click(() => toggle(view, providers))
    .children(rings)
    .when(!shown.length, (el) => el.child(div().text_size(11.5).text_color(t.dim).child(collapsed ? "–" : "사용량 없음")));
  // popup이 열려 있으면 같은 내용의 hover 카드를 겹쳐 띄우지 않는다.
  const body = open
    ? box
    : HoverCard.new("usage-hover").anchor("bottom_left").open_delay(200).close_delay(100)
      .trigger(box)
      .content(div().pb(GAP).child(panel(t, providers, false, null, null, at)));
  return v_flex().size_full().bg(t.chrome).pb(CARD_BELOW).px(collapsed ? 0 : SIDE_PAD).child(body);
}
