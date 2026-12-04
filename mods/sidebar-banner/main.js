// 왼쪽 사이드바 맨 위 줄. 오늘 날짜와 지금 시각을 보여 준다.
// 사이드바가 rail로 접히면 그 줄은 창 버튼이 차지하므로 아무것도 그리지 않는다.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, layout, checking, window as appWindow } from "herdr";

const TRAFFIC_LIGHTS_W = 76;
const DAYS = ["일", "월", "화", "수", "목", "금", "토"];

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
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

export default class SidebarBanner extends View {
  init(_props, cx) {
    if (checking()) return;
    // 분이 바뀔 때만 다시 그린다.
    this.minute = new Date().getMinutes();
    cx.timer.every(1_000, (cx) => {
      const minute = new Date().getMinutes();
      if (minute === this.minute || appWindow()?.visible === false) return;
      this.minute = minute;
      cx.notify();
    });
  }

  render() {
    const t = theme();
    const bar = h_flex().size_full().bg(t.chrome).border_b(2).border_color(t.border);
    if (narrow()) return bar;
    const now = new Date();
    // foreground보다 살짝 어둡게: 불투명도 80%.
    const color = `${t.foreground.slice(0, 7)}cc`;
    const mac = appWindow()?.platform === "macos" && !appWindow()?.fullscreen;
    return bar.pl(mac ? TRAFFIC_LIGHTS_W : 12).pr(12).gap(8).items_center().text_size(12)
      .child(div().flex_1().min_w(0).truncate().text_color(color).child(`${now.getMonth() + 1}월 ${now.getDate()}일 ${DAYS[now.getDay()]}요일`))
      .child(div().flex_none().font_semibold().text_color(color).child(`${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`));
  }
}
