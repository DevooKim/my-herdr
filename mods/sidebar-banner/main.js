// 왼쪽 사이드바 맨 위 줄. 오늘 날짜와 지금 시각을 보여 준다.
// 사이드바가 rail로 접히면 그 줄은 창 버튼이 차지하므로 아무것도 그리지 않는다.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, layout, props, checking, window as appWindow } from "herdr";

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
    // border: false면 아래 구분선을 그리지 않는다. 탭 바처럼 선 없이 배경 위에 두는 layout에서 쓴다.
    // pill: true면 날짜와 시각을 선택된 탭과 같은 모양의 칩 안에 넣는다.
    const bar = h_flex().size_full().bg(t.chrome).when(props()?.border !== false, (el) => el.border_b(2).border_color(t.border));
    if (narrow()) return bar;
    const now = new Date();
    // foreground보다 살짝 어둡게: 불투명도 80%.
    const color = `${t.foreground.slice(0, 7)}cc`;
    const mac = appWindow()?.platform === "macos" && !appWindow()?.fullscreen;
    const date = `${now.getMonth() + 1}월 ${now.getDate()}일 ${DAYS[now.getDay()]}요일`;
    const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    bar.pl(mac ? TRAFFIC_LIGHTS_W : 12).items_center();
    // 칩은 아래 사이드바 목록의 오른쪽 끝에 맞춘다.
    if (props()?.pill) return bar.child(this.pill(t, date, time));
    bar.pr(12);
    return bar.gap(8).text_size(12)
      .child(div().flex_1().min_w(0).truncate().text_color(color).child(date))
      .child(div().flex_none().font_semibold().text_color(color).child(time));
  }

  // 선택된 탭(bookmark-tabs)과 같은 모양의 칩. 크기·테두리·배경을 그쪽과 맞춘다.
  pill(t, date, time) {
    const root = layout();
    const bg = find(root, "sidebar")?.background ?? find(root, "sidebar-lists")?.background ?? t.raised;
    return h_flex().flex_1().min_w(0).h(29).px(10).gap(7).rounded(7).items_center().text_size(12.8)
      .border(1).border_color("#ffffff66").bg(bg).text_color(t.foreground)
      .child(div().flex_1().min_w(0).truncate().child(date))
      .child(div().flex_none().font_semibold().child(time));
  }
}
